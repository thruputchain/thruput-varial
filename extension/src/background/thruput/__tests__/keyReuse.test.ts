import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { Keypair } from "stellar-sdk";
import {
  createPubkeyAccount,
  createTransaction,
  defaultWalletAdapter,
  Ed25519Signer,
  signTransaction,
} from "@thruputchain/client";
import { ERC20 } from "@thruputchain/client/contracts";
import {
  blockHeight,
  gasAmount,
  networkHash,
  sha256Hash,
} from "@thruputchain/protocol";

import { encodeSep53Message } from "helpers/stellar";

import { ed25519SignerEntry } from "../signer";

/**
 * Thruput and Stellar use the same Ed25519 keys. That is safe only while no
 * message for one chain can be a valid message for the other:
 *
 * - Every Stellar signature in the background signs a 32-byte hash.
 * - Every Thruput signature signs a domain-separated preimage that is longer
 *   than 32 bytes.
 *
 * These tests fail if either side starts to sign something else.
 */

const background = join(__dirname, "../..");

/**
 * Every call to `.sign(` in the background, and what it signs. A new call
 * fails this test until someone checks it and adds it here.
 */
const REVIEWED_SIGN_CALLS: Record<string, string> = {
  "helpers/migration.ts": "Stellar transactions: the 32-byte transaction hash",
  "messageListener/handlers/migrateAccounts.ts":
    "Stellar transactions: the 32-byte transaction hash",
  "messageListener/handlers/signAuthEntry.ts":
    "Soroban auth entries: Sdk.hash(entry), 32 bytes",
  "messageListener/handlers/signBlob.ts":
    "SEP-53 messages: encodeSep53Message, a 32-byte hash",
  "messageListener/handlers/signFreighterTransaction.ts":
    "Stellar transactions: the 32-byte transaction hash",
  "messageListener/handlers/signTransaction.ts":
    "Stellar transactions: the 32-byte transaction hash",
  "thruput/signer.ts": "Thruput transactions: a domain-separated preimage",
};

const signCallFiles = () =>
  execFileSync("grep", ["-rlE", "\\.sign\\(", background], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .map((file) => relative(background, file))
    .filter((file) => !file.includes("__tests__"))
    .sort();

describe("Ed25519 key reuse across Stellar and Thruput", () => {
  it("has no unreviewed signing call in the background", () => {
    expect(signCallFiles()).toEqual(Object.keys(REVIEWED_SIGN_CALLS).sort());
  });

  it("signs a 32-byte hash for SEP-53 messages", () => {
    expect(encodeSep53Message("any message")).toHaveLength(32);
    expect(
      readFileSync(
        join(background, "messageListener/handlers/signBlob.ts"),
        "utf8",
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
});
