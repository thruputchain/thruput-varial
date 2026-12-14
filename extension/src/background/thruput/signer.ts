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
 * Signs a SignedOp operation's preimage. The preimage starts with the
 * "SignedOp" domain separator and is longer than 32 bytes, so it can never be
 * a Stellar transaction hash. Refuse anything shorter.
 */
export const signOperationPreimage = (key: Keypair, preimage: Uint8Array) => {
  if (preimage.length <= 32)
    throw new Error("A Thruput preimage must be longer than a hash");
  return new Uint8Array(key.sign(Buffer.from(preimage)));
};
