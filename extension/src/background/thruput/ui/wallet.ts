import {
  parseWalletIdentifier,
  WalletProviderError,
} from "@thruputchain/client/provider";

import {
  IS_LOCALNET_AVAILABLE,
  THRUPUT_NETWORKS,
  ThruputNetwork,
} from "thruput/networks";
import type {
  ThruputState,
  ThruputUiResult,
  ThruputUiAction,
} from "thruput/types";

import { store } from "../context";
import { importThruputAccount } from "../importAccount";
import {
  clearVerifiedThruputClients,
  connectThruput,
  readThruputNetworkHash,
} from "../network";
import { requestText } from "../policy";
import { revoke } from "../provider";
import {
  accountFor,
  assertCurrent,
  grants,
  invalidate,
  publish,
} from "../session";
import type { SessionRequest, UiRequest } from "./types";

/** Thruput mode decides which home screen opens. It does not need an unlock. */
export const getMode = async () => (await store.read()).thruputMode === true;

export const setMode = async ({ message }: UiRequest) => {
  const { enabled } = message;
  if (typeof enabled !== "boolean")
    throw new WalletProviderError(-32602, "Invalid Thruput mode");
  await store.update((next) => {
    next.thruputMode = enabled;
  });
  return enabled;
};

export const getState = ({ value }: SessionRequest): ThruputState => ({
  network: value.data.network,
  networkHash: value.data.networkHash,
  accounts: value.vault.accounts,
  sites: [...grants.keys()],
  outgoing: value.vault.sessionKey ? value.data.outgoing : [],
  locked: !value.vault.sessionKey,
  selectedAccount: value.data.selectedAccounts?.[value.data.networkHash],
});

export const selectAccount = async ({ message, value }: SessionRequest) => {
  const address = parseWalletIdentifier(message.account);
  accountFor(value, address);
  invalidate();
  await store.update((next) => {
    next.selectedAccounts ||= {};
    next.selectedAccounts[value.data.networkHash] = address;
    next.approvals = [];
  });
  await publish();
  return null;
};

export const importAccount = async ({
  message,
}: SessionRequest): Promise<ThruputUiResult<ThruputUiAction.IMPORT>> => {
  const password = requestText(message.password);
  const input =
    message.kind === "thruput-prototype-v1"
      ? {
          kind: "thruput-prototype-v1" as const,
          mnemonic: requestText(message.mnemonic, 4096),
          index: Number(message.index),
        }
      : message.kind === "thruput-seed-v1"
        ? {
            kind: "thruput-seed-v1" as const,
            seed: requestText(message.seed, 66),
          }
        : undefined;
  if (!input)
    throw new WalletProviderError(-32602, "Unsupported import format");
  const result = await importThruputAccount(input, password);
  invalidate();
  await publish();
  return result;
};

export const revokeSite = async ({ message }: SessionRequest) => {
  await revoke(requestText(message.origin));
  return null;
};

export const changeNetwork = async ({ message, value }: SessionRequest) => {
  const network = requestText(message.network) as ThruputNetwork;
  if (
    !Object.values(ThruputNetwork).includes(network) ||
    (network === ThruputNetwork.LOCALNET && !IS_LOCALNET_AVAILABLE)
  )
    throw new WalletProviderError(-32602, "Unsupported network");
  const { networkHash } = THRUPUT_NETWORKS[network];
  clearVerifiedThruputClients();
  await connectThruput({ network, networkHash });
  await assertCurrent(value.epoch);
  invalidate();
  await store.update((next) => {
    next.network = network;
    next.networkHash = networkHash;
    next.approvals = [];
  });
  await publish();
  return null;
};

/**
 * Futurenet can reset. The user confirms before the wallet trusts the new
 * network identity. Approvals and connections for the old identity end.
 */
export const resetNetwork = async ({ value }: SessionRequest) => {
  if (value.data.network !== ThruputNetwork.FUTURENET)
    throw new WalletProviderError(-32602, "Unsupported network");
  const networkHash = await readThruputNetworkHash(value.data.network);
  await assertCurrent(value.epoch);
  if (networkHash === value.data.networkHash) return networkHash;
  clearVerifiedThruputClients();
  invalidate();
  await store.update((next) => {
    next.networkHash = networkHash;
    next.approvals = [];
  });
  await publish();
  return networkHash;
};
