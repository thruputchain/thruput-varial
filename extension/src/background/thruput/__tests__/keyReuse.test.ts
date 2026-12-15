import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Keypair } from "stellar-sdk";
import {
  createPubkeyAccount,
  createTransaction,
  defaultWalletAdapter,
  Ed25519Signer,
  signedOperationPreimage,
  signTransaction,
} from "@thruputchain/client";
import {
  ContractTypeDefKind,
  ContractTypeKind,
} from "@thruputchain/client/contract";
import { ERC20 } from "@thruputchain/client/contracts";
import {
  blockHeight,
  contractAddress,
  gasAmount,
  networkHash,
  sha256Hash,
} from "@thruputchain/protocol";

import { encodeSep53Message } from "helpers/stellar";

import {
  ed25519SignerEntry,
  SIGNED_OP_SEPARATOR,
  signOperationPreimage,
} from "../signer";

/**
 * Thruput and Stellar use the same Ed25519 keys. That is safe only while no
 * message for one chain can be a valid message for the other:
 *
 * - Every Stellar signature in the background signs a 32-byte hash. Stellar
 *   also accepts signed payloads of at most 64 bytes (CAP-40).
 * - Every Thruput signature signs a domain-separated preimage that is longer
 *   than 32 bytes. A SignedOp preimage is longer than 64 bytes.
 *
 * These tests fail if either side starts to sign something else.
 */

const background = join(__dirname, "../..");

/**
 * Every signing call in the background, and what it signs. A new call fails
 * this test until someone checks it and updates the count here.
 */
const REVIEWED_SIGN_CALLS: Record<string, { count: number; signs: string }> = {
  "helpers/migration.ts": {
    count: 3,
    signs: "Stellar transactions: the 32-byte transaction hash",
  },
  "messageListener/handlers/migrateAccounts.ts": {
    count: 2,
    signs: "Stellar transactions: the 32-byte transaction hash",
  },
  "messageListener/handlers/signAuthEntry.ts": {
    count: 1,
    signs: "Soroban auth entries: Sdk.hash(entry), 32 bytes",
  },
  "messageListener/handlers/signBlob.ts": {
    count: 1,
    signs: "SEP-53 messages: encodeSep53Message, a 32-byte hash",
  },
  "messageListener/handlers/signFreighterTransaction.ts": {
    count: 1,
    signs: "Stellar transactions: the 32-byte transaction hash",
  },
  "messageListener/handlers/signTransaction.ts": {
    count: 1,
    signs: "Stellar transactions: the 32-byte transaction hash",
  },
  "thruput/signer.ts": {
    count: 2,
    signs:
      "Thruput transactions and SignedOp operations: domain-separated preimages, longer than 32 bytes",
  },
};

/** Method calls and property reads that can sign with an Ed25519 key. */
const SIGN_CALL =
  /\.(?:sign|signDecorated|signPayloadDecorated)\b|\bsign\.detached\b|\[\s*["'`]sign\w*["'`]\s*\]|\{[^}]*\bsign\b[^}]*\}\s*=/g;

const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory())
      return entry.name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

const signCalls = () => {
  const counts: Record<string, number> = {};
  for (const file of sourceFiles(background)) {
    const count =
      withoutComments(readFileSync(file, "utf8")).match(SIGN_CALL)?.length ?? 0;
    if (count > 0) counts[relative(background, file)] = count;
  }
  return counts;
};

describe("Ed25519 key reuse across Stellar and Thruput", () => {
  it("has no unreviewed signing call in the background", () => {
    expect(signCalls()).toEqual(
      Object.fromEntries(
        Object.entries(REVIEWED_SIGN_CALLS).map(([file, { count }]) => [
          file,
          count,
        ]),
      ),
    );
  });

  it("finds other ways to sign", () => {
    for (const call of [
      "key.signDecorated(data)",
      "key.signPayloadDecorated(data)",
      "nacl.sign.detached(data, secret)",
      'key["sign"](data)',
      "const { sign } = key;",
    ])
      expect(call.match(SIGN_CALL)).toHaveLength(1);
  });

  it("signs a 32-byte hash for SEP-53 messages", () => {
    expect(encodeSep53Message("any message")).toHaveLength(32);
    expect(
      withoutComments(
        readFileSync(
          join(background, "messageListener/handlers/signBlob.ts"),
          "utf8",
        ),
      ),
    ).toContain("sign(signPayload)");
  });

  it("signs a Thruput preimage that is longer than a hash", async () => {
    const seed = new Uint8Array(32).fill(8);
    const key = Keypair.fromRawEd25519Seed(Buffer.from(seed));
    const account = createPubkeyAccount({ signer: new Ed25519Signer(seed) });
    const messages: Uint8Array[] = [];
    const sign = key.sign.bind(key);
    jest.spyOn(key, "sign").mockImplementation((message) => {
      messages.push(new Uint8Array(message));
      return sign(message);
    });
    const transaction = createTransaction({
      invocation: defaultWalletAdapter.createRootInvocation(account.address, {
        gasLimit: gasAmount(1_000_000n),
        invocation: ERC20.v0_1.transfer.invocation(
          account.address,
          gasAmount(500_000n),
          { receiver: account.address, amount: 1n },
        ),
      }),
      uniquifier: { nonce: 1n, block_expiry_height: blockHeight(100n) },
      auth_claim: account.authClaim,
      contracts_to_deploy: [],
    });
    await signTransaction(
      transaction,
      [ed25519SignerEntry(key)],
      networkHash(sha256Hash(new Uint8Array(32).fill(4))),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].length).toBeGreaterThan(32);
  });

  it("signs only a SignedOp preimage, never a Stellar hash or payload", () => {
    const key = Keypair.fromRawEd25519Seed(Buffer.from(new Uint8Array(32)));
    const preimage = signedOperationPreimage({
      network: networkHash(sha256Hash(new Uint8Array(32).fill(4))),
      verifyingContract: contractAddress(new Uint8Array(32).fill(5)),
      typeDef: {
        v: ContractTypeDefKind.TypeDefStruct,
        struct_def: {
          name: {
            crate_name: "test",
            major: "0.1",
            module_path: "test",
            declared: "Request",
          },
          type_params: [],
          fields: [],
        },
      } as never,
      type: { v: ContractTypeKind.U8 },
      blockExpiryHeight: blockHeight(1n),
      nonce: 1n,
      body: new Uint8Array([1]),
    });
    // The separator constant matches the client's preimage.
    expect(preimage.slice(0, SIGNED_OP_SEPARATOR.length)).toEqual(
      SIGNED_OP_SEPARATOR,
    );
    expect(preimage.length).toBeGreaterThan(64);
    expect(
      key.verify(
        Buffer.from(preimage),
        Buffer.from(signOperationPreimage(key, preimage)),
      ),
    ).toBe(true);
    // A 32-byte hash, a 64-byte payload that starts with the separator, and a
    // longer message without it.
    const payload = new Uint8Array(64);
    payload.set(SIGNED_OP_SEPARATOR);
    for (const message of [new Uint8Array(32), payload, new Uint8Array(100)])
      expect(() => signOperationPreimage(key, message)).toThrow(
        "not a SignedOp preimage",
      );
  });
});
