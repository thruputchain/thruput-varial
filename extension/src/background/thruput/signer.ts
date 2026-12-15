import type { Keypair } from "stellar-sdk";
import type { SignerEntry } from "@thruputchain/client/transaction";
import {
  CryptographicScheme,
  ed25519PublicKey,
  ed25519Signature,
} from "@thruputchain/protocol";

/**
 * Varial software keys are Ed25519 only. The client attaches this key as the
 * envelope's `pubkey_claim_key`; there is no ML-DSA-65 signer here.
 */
export const ed25519SignerEntry = (key: Keypair): SignerEntry => ({
  publicKeyId: 0n,
  signer: {
    publicKey: {
      scheme: CryptographicScheme.Ed25519,
      ed25519: ed25519PublicKey(new Uint8Array(key.rawPublicKey())),
    },
    sign: async (message) => ({
      scheme: CryptographicScheme.Ed25519,
      ed25519: ed25519Signature(new Uint8Array(key.sign(message))),
    }),
  },
});

/**
 * The "SignedOp" domain separator: the CXS bytes of
 * `DomainSeparator { ext: 0, domain_separator: "SignedOp" }`. Every SignedOp
 * preimage starts with it. The key-reuse test checks it against the client.
 */
export const SIGNED_OP_SEPARATOR = new Uint8Array([
  0x00,
  0x08,
  ...new TextEncoder().encode("SignedOp"),
]);

/**
 * Signs a SignedOp operation's preimage. Stellar signs 32-byte hashes, and
 * signed payloads of at most 64 bytes (CAP-40). A SignedOp preimage starts
 * with its domain separator and is longer than 64 bytes, so it is never one
 * of them. Refuse any other message.
 */
export const signOperationPreimage = (key: Keypair, preimage: Uint8Array) => {
  if (
    preimage.length <= 64 ||
    !SIGNED_OP_SEPARATOR.every((byte, index) => preimage[index] === byte)
  )
    throw new Error("The message is not a SignedOp preimage");
  return new Uint8Array(key.sign(Buffer.from(preimage)));
};
