import { Keypair } from "stellar-sdk";
import {
  signTransaction,
  serializeSignedTransaction,
  hashSignedTransaction,
  toHex0x,
  toBase58,
} from "@thruputchain/client";
import {
  networkHash,
  sha256Hash,
  type Transaction,
} from "@thruputchain/protocol";
import { WalletProviderError } from "@thruputchain/client/provider";

import { buildStore } from "background/store";
import {
  allAccountsSelector,
  hashKeySelector,
  publicKeySelector,
} from "background/ducks/session";
import {
  browserLocalStorage,
  dataStorageAccess,
} from "background/helpers/dataStorageAccess";
import { getEncryptedTemporaryData } from "background/helpers/session";
import { getKeyIdList, HW_PREFIX } from "background/helpers/account";
import { thruputAccount } from "thruput/accounts";
import { ed25519SignerEntry, signOperationPreimage } from "./signer";

const localStore = dataStorageAccess(browserLocalStorage);

export const getThruputVault = async () => {
  const store = await buildStore();
  const state = store.getState();
  const sessionKey = hashKeySelector(state)?.key || "";
  const accounts = sessionKey
    ? allAccountsSelector(state)
        .filter((account) => !account.hardwareWalletType)
        .map((account) => ({
          ...thruputAccount(account.publicKey, account.name),
          ...(account.importSource
            ? { importSource: account.importSource }
            : {}),
        }))
    : [];
  // This session marker stays in the background. Never include it in messages.
  return {
    sessionKey,
    accounts,
    activePublicKey: publicKeySelector(state),
  };
};

/**
 * Runs `signWith` with the software key of `accountAddress`, and returns its result
 * only if the session has not changed meanwhile.
 */
const withAccountKey = async <T>(
  accountAddress: string,
  expectedSession: string,
  signWith: (key: Keypair) => Promise<T>,
): Promise<T> => {
  const snapshot = await getThruputVault();
  const account = snapshot.accounts.find((a) => a.address === accountAddress);
  if (!expectedSession || snapshot.sessionKey !== expectedSession || !account) {
    throw new WalletProviderError(4100, "Wallet session changed");
  }
  const store = await buildStore();
  const keyIds = (await getKeyIdList({ localStore })) as string[];
  // Do not assume vault IDs and the filtered account list have matching indexes.
  for (const keyName of keyIds) {
    if (keyName.includes(HW_PREFIX)) continue;
    const secret = await getEncryptedTemporaryData({
      localStore,
      sessionStore: store,
      keyName,
    });
    if (!secret) continue;
    const key = Keypair.fromSecret(secret);
    if (key.publicKey() !== account.stellarPublicKey) continue;
    const result = await signWith(key);
    const latest = await getThruputVault();
    if (
      latest.sessionKey !== expectedSession ||
      !latest.accounts.some((a) => a.address === accountAddress)
    ) {
      throw new WalletProviderError(4100, "Wallet session changed");
    }
    return result;
  }
  throw new WalletProviderError(4100, "Software account is unavailable");
};

/** Only called after transaction policy and explicit user approval. */
export const signThruputTransaction = (
  transaction: Transaction,
  accountAddress: string,
  chainHash: Uint8Array,
  expectedSession: string,
) =>
  withAccountKey(accountAddress, expectedSession, async (key) => {
    const signed = await signTransaction(
      transaction,
      [ed25519SignerEntry(key)],
      networkHash(sha256Hash(new Uint8Array(chainHash))),
    );
    return {
      signedTransaction: toHex0x(serializeSignedTransaction(signed)),
      hash: toBase58(hashSignedTransaction(signed)),
    };
  });

/** Only called after the user approved this typed operation. */
export const signThruputOperation = (
  preimage: Uint8Array,
  accountAddress: string,
  expectedSession: string,
) =>
  withAccountKey(accountAddress, expectedSession, async (key) => ({
    signature: toHex0x(signOperationPreimage(key, preimage)),
  }));
