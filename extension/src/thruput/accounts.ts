import { StrKey } from "stellar-sdk";
import {
  derivePubkeyAccountAddress,
  pubkeyAccountPreimage,
  toBase58,
} from "@thruputchain/client";
import { CryptographicScheme, ed25519PublicKey } from "@thruputchain/protocol";
import type { WalletAccount } from "@thruputchain/client/provider";
import type { Account } from "@shared/api/types";

/** One signer can control distinct addresses on Stellar and Thruput. */
export interface ThruputAccount extends WalletAccount {
  stellarPublicKey: string;
  name: string;
  importSource?: Account["importSource"];
}

/** Provider objects use exact schemas; wallet-only metadata stays internal. */
export const toProviderAccount = ({
  address,
  publicKey,
  nonce,
}: WalletAccount): WalletAccount => ({ address, publicKey, nonce });

export const thruputAccount = (
  stellarPublicKey: string,
  name: string,
): ThruputAccount => {
  const key = ed25519PublicKey(
    new Uint8Array(StrKey.decodeEd25519PublicKey(stellarPublicKey)),
  );
  return {
    stellarPublicKey,
    name,
    publicKey: toBase58(key),
    nonce: "0",
    address: toBase58(
      derivePubkeyAccountAddress(
        pubkeyAccountPreimage(
          { scheme: CryptographicScheme.Ed25519, ed25519: key },
          0n,
        ),
      ),
    ),
  };
};
