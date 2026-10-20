import { Keypair } from "stellar-sdk";
import {
  deserializeSignedTransaction,
  fromHex0x,
  hashFromHex,
  hashSignedTransaction,
  serializeSignedTransaction,
  signTransaction,
  toHex0x,
  toBase58,
  fixedFromBase58,
} from "@thruputchain/client";
import {
  parseTransactionHex,
  parseWalletAccount,
} from "@thruputchain/client/provider";
import { CryptographicScheme, networkHash } from "@thruputchain/protocol";
import { thruputAccount } from "thruput/accounts";
import { inspectThruputTransaction } from "thruput/transactions";
import { ed25519SignerEntry } from "../signer";
import vectors from "./fixtures/pubkeyAuthVectors.json";

const hex = (value: string) => `0x${value}`;
const { ed25519, mldsa65 } = vectors;
const key = Keypair.fromRawEd25519Seed(Buffer.from(ed25519.seed, "hex"));
const account = thruputAccount(key.publicKey(), "Bootstrap 0");

describe("Thruput pubkey auth against the shared protocol vectors", () => {
  it("derives the key-hash pubkey-account address for a Freighter Ed25519 key", () => {
    expect(account.publicKey).toBe(
      toBase58(fromHex0x(hex(ed25519.public_key))),
    );
    expect(account.address).toBe(
      toBase58(fromHex0x(hex(ed25519.accounts[0].address))),
    );
  });

  it("signs with the account key attached as pubkey_claim_key", async () => {
    const transaction = parseTransactionHex(hex(ed25519.sign.transaction_xdr));
    const signed = await signTransaction(
      transaction,
      [ed25519SignerEntry(key)],
      networkHash(hashFromHex(hex(ed25519.sign.network_hash))),
    );
    expect(signed.pubkey_claim_key).toEqual({
      scheme: CryptographicScheme.Ed25519,
      ed25519: fixedFromBase58(account.publicKey, 32),
    });
    expect(toHex0x(serializeSignedTransaction(signed))).toBe(
      hex(ed25519.sign.signed_transaction_xdr),
    );
    expect(toHex0x(hashSignedTransaction(signed))).toBe(
      hex(ed25519.sign.transaction_hash),
    );
  });

  it("decodes an ML-DSA-65 envelope without treating it as a wallet account", () => {
    const signed = deserializeSignedTransaction(
      fromHex0x(hex(mldsa65.signed_transaction_xdr)),
    );
    expect(signed.pubkey_claim_key?.scheme).toBe(CryptographicScheme.MlDsa65);
    expect(toHex0x(hashSignedTransaction(signed))).toBe(
      hex(mldsa65.transaction_hash),
    );
  });

  it("refuses to sign a transaction whose claim names an ML-DSA-65 key", () => {
    expect(() =>
      inspectThruputTransaction(hex(mldsa65.transaction_xdr), account),
    ).toThrow(expect.objectContaining({ code: 4100 }));
  });

  it("does not accept an ML-DSA-65 key as a wallet account", () => {
    expect(() =>
      parseWalletAccount({
        address: toBase58(fromHex0x(hex(mldsa65.address))),
        publicKey: toBase58(fromHex0x(hex(mldsa65.public_key))),
        nonce: "0",
      }),
    ).toThrow(expect.objectContaining({ code: -32602 }));
  });
});
