import { Keypair } from "stellar-sdk";
import {
  createPubkeyAccount,
  createTransaction,
  defaultWalletAdapter,
  Ed25519Signer,
  serializeTransaction,
  toHex0x,
  toBase58,
  type WalletTokenRef,
} from "@thruputchain/client";
import { DefaultWallet, ERC20, Token } from "@thruputchain/client/contracts";
import {
  authTokenPayload,
  blockHeight,
  codec,
  contractAddress,
  contractEntrypointID,
  gasAmount,
  serialize,
  type AuthTokenNode,
} from "@thruputchain/protocol";
import { thruputAccount } from "../accounts";
import {
  describeThruputAmounts,
  inspectThruputTransaction,
  MAX_REVIEW_GRANTS,
  type ThruputGrantReview,
} from "../transactions";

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
  it("shows a Token transfer in a wallet request", () => {
    const invocation = Token.v0_1.transfer.invocation(
      recipient,
      gasAmount(500_000n),
      {
        receiver: recipient,
        amount: 123n,
      },
    );
    const tx = build(
      defaultWalletAdapter.createRootInvocation(account.address, {
        gasLimit: gasAmount(1_000_000n),
        invocation,
      }),
    );
    const { review } = inspectThruputTransaction(
      toHex0x(serializeTransaction(tx)),
      wireAccount,
    );
    expect(review.calls[0].transfer).toEqual({
      recipient: toBase58(recipient),
      rawAmount: "123",
    });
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

  describe("auth tokens", () => {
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
      tokens: [] as WalletTokenRef[],
    };
    const consumer = contractAddress(new Uint8Array(32).fill(3));
    const node = (children: AuthTokenNode[] = []): AuthTokenNode => ({
      consumer_address: consumer,
      payload: authTokenPayload(new Uint8Array([1, 2])),
      child_nodes: children as AuthTokenNode["child_nodes"],
    });
    const encode = (grant: AuthTokenNode) =>
      serialize(grant, codec.AuthTokenNode);
    const review = (args: DefaultWallet.v0_1.ExecuteArgs) =>
      inspectThruputTransaction(
        toHex0x(
          serializeTransaction(
            build(
              DefaultWallet.v0_1.execute.invocation(
                account.address,
                gasAmount(1_000_000n),
                args,
              ),
            ),
          ),
        ),
        wireAccount,
      ).review;

    it("shows a minted grant and the call that gets it", () => {
      const result = review({
        mints: [encode(node())],
        calls: [
          { ...call, tokens: [{ case: "Minted", value: [0n] }] },
          { ...call, tokens: [] },
        ],
      });
      expect(result.grants).toEqual([
        { consumer: toBase58(consumer), payload: "0x0102", children: [] },
      ]);
      expect(result.calls.map((item) => item.tokens)).toEqual([
        [{ kind: "minted", grant: "1" }],
        [],
      ]);
      // Adding token amounts keeps the grants and tokens.
      const described = describeThruputAmounts(result, []);
      expect(described.grants).toEqual(result.grants);
      expect(described.calls[0].tokens).toEqual(result.calls[0].tokens);
    });

    it("shows the grants that a grant passes on", () => {
      const result = review({
        mints: [encode(node([node(), node([node()])]))],
        calls: [{ ...call, tokens: [{ case: "Minted", value: [0n] }] }],
      });
      const [grant] = result.grants;
      expect(grant.children).toHaveLength(2);
      expect(grant.children[1].children).toEqual([
        { consumer: toBase58(consumer), payload: "0x0102", children: [] },
      ]);
    });

    it("shows a token that an earlier call returns", () => {
      const result = review({
        mints: [],
        calls: [
          call,
          {
            ...call,
            tokens: [{ case: "Returned", value: { call: 0n, index: 1n } }],
          },
        ],
      });
      expect(result.grants).toEqual([]);
      expect(result.calls[1].tokens).toEqual([
        { kind: "returned", call: "1", index: "2" },
      ]);
    });

    it("shows the raw bytes of a grant that it cannot read", () => {
      const result = review({
        mints: [new Uint8Array([0xab, 0xcd])],
        calls: [{ ...call, tokens: [{ case: "Minted", value: [0n] }] }],
      });
      expect(result.grants).toEqual([
        { consumer: null, payload: "0xabcd", children: [] },
      ]);
    });

    it(`shows ${MAX_REVIEW_GRANTS} grants and refuses more`, () => {
      // A full tree within the protocol's limit of 4 children: 1, 5 or 21 nodes.
      const full = (depth: number): AuthTokenNode =>
        node(depth ? Array.from({ length: 4 }, () => full(depth - 1)) : []);
      const count = (grants: ThruputGrantReview[]): number =>
        grants.reduce((sum, grant) => sum + 1 + count(grant.children), 0);
      const largest = [encode(full(2)), encode(full(1)), encode(full(1))];
      const unreadable = new Uint8Array(2);
      expect(
        count(
          review({ mints: [...largest, unreadable], calls: [call] }).grants,
        ),
      ).toBe(MAX_REVIEW_GRANTS);
      for (const mints of [
        [...largest, unreadable, unreadable],
        [...largest, encode(full(0)), encode(full(0))],
        [...largest, encode(node([node()]))],
      ])
        expect(() => review({ mints, calls: [call] })).toThrow(
          `The wallet shows at most ${MAX_REVIEW_GRANTS} grants`,
        );
    });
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
