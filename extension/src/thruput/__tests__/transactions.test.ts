import { Keypair } from "stellar-sdk";
import {
  createPubkeyAccount,
  createTransaction,
  defaultWalletAdapter,
  Ed25519Signer,
  serializeTransaction,
  toHex0x,
  toBase58,
} from "@thruputchain/client";
import { DefaultWallet, ERC20 } from "@thruputchain/client/contracts";
import {
  blockHeight,
  contractAddress,
  contractEntrypointID,
  gasAmount,
} from "@thruputchain/protocol";
import { thruputAccount } from "../accounts";
import { inspectThruputTransaction } from "../transactions";

const seed = new Uint8Array(32).fill(7);
const account = createPubkeyAccount({ signer: new Ed25519Signer(seed) });
const wireAccount = thruputAccount(
  Keypair.fromRawEd25519Seed(Buffer.from(seed)).publicKey(),
  "Account 1",
);
const recipient = contractAddress(new Uint8Array(32).fill(9));
const build = (
  invocation = defaultWalletAdapter.createRootInvocation(account.address, {
    gasLimit: gasAmount(1_000_000n),
    invocation: ERC20.v0_1.transfer.invocation(recipient, gasAmount(500_000n), {
      receiver: recipient,
      amount: 1n,
    }),
  }),
) =>
  createTransaction({
    invocation,
    uniquifier: { nonce: 1n, block_expiry_height: blockHeight(100n) },
    contracts_to_deploy: [],
    auth_claim: account.authClaim,
  });

describe("Thruput transaction review", () => {
  it("rejects a changed auth nonce and an unknown wallet entrypoint", () => {
    const transaction = build();
    transaction.auth_claim = {
      ...account.authClaim,
      pubkey_preimage: { ...account.authClaim.pubkey_preimage, nonce: 1n },
    };
    expect(() =>
      inspectThruputTransaction(
        toHex0x(serializeTransaction(transaction)),
        wireAccount,
      ),
    ).toThrow();
    const unknown = build();
    unknown.invocation.entrypoint = contractEntrypointID(
      new Uint8Array(8).fill(255),
    );
    expect(() =>
      inspectThruputTransaction(
        toHex0x(serializeTransaction(unknown)),
        wireAccount,
      ),
    ).toThrow("Unsupported Thruput wallet entrypoint");
  });

  it("reserves the signature wrapper budget and rejects oversized batches", () => {
    expect(() =>
      inspectThruputTransaction(`0x${"00".repeat(1_048_501)}`, wireAccount),
    ).toThrow();
    const inner = ERC20.v0_1.transfer.invocation(
      recipient,
      gasAmount(500_000n),
      { receiver: recipient, amount: 1n },
    );
    const transaction = build(
      DefaultWallet.v0_1.execute.invocation(
        account.address,
        gasAmount(1_000_000n),
        {
          mints: [],
          calls: Array.from({ length: 17 }, () => ({
            target: recipient,
            entrypoint: inner.entrypoint,
            gas_limit: inner.gas_limit,
            calldata: inner.calldata,
            tokens: [],
          })),
        },
      ),
    );
    expect(() =>
      inspectThruputTransaction(
        toHex0x(serializeTransaction(transaction)),
        wireAccount,
      ),
    ).toThrow("Expected 1 to 16 wallet calls");
  });
  it("decodes a wallet transfer without confusing its root and target", () => {
    const bytes = toHex0x(serializeTransaction(build()));
    const { review, transaction } = inspectThruputTransaction(
      bytes,
      wireAccount,
    );
    expect(toHex0x(serializeTransaction(transaction))).toBe(bytes);
    expect(review.root).toBe(wireAccount.address);
    expect(review.calls[0]).toMatchObject({
      target: toBase58(recipient),
      transfer: { recipient: toBase58(recipient), rawAmount: "1" },
    });
  });

  it("rejects trailing bytes and a substituted root account", () => {
    const transaction = build();
    expect(() =>
      inspectThruputTransaction(
        `${toHex0x(serializeTransaction(transaction))}00`,
        wireAccount,
      ),
    ).toThrow();
    transaction.invocation.invoked_address = recipient;
    expect(() =>
      inspectThruputTransaction(
        toHex0x(serializeTransaction(transaction)),
        wireAccount,
      ),
    ).toThrow();
  });

  it("rejects wallet calls that mint or forward auth tokens", () => {
    const inner = ERC20.v0_1.transfer.invocation(
      recipient,
      gasAmount(500_000n),
      { receiver: recipient, amount: 1n },
    );
    const call = {
      target: recipient,
      entrypoint: inner.entrypoint,
      gas_limit: inner.gas_limit,
      calldata: inner.calldata,
      tokens: [],
    };
    const tokenRef = { case: "Minted" as const, value: [0n] as const };
    for (const args of [
      { mints: [new Uint8Array(32)], calls: [call] },
      { mints: [], calls: [{ ...call, tokens: [tokenRef] }] },
    ]) {
      const transaction = build(
        DefaultWallet.v0_1.execute.invocation(
          account.address,
          gasAmount(1_000_000n),
          args,
        ),
      );
      expect(() =>
        inspectThruputTransaction(
          toHex0x(serializeTransaction(transaction)),
          wireAccount,
        ),
      ).toThrow(
        "Wallet calls that mint or forward auth tokens are not supported",
      );
    }
  });

  it("rejects empty batches", () => {
    const transaction = build(
      DefaultWallet.v0_1.execute.invocation(
        account.address,
        gasAmount(1_000_000n),
        { mints: [], calls: [] },
      ),
    );
    expect(() =>
      inspectThruputTransaction(
        toHex0x(serializeTransaction(transaction)),
        wireAccount,
      ),
    ).toThrow("Expected 1 to 16 wallet calls");
  });
});
