import {
  parseWalletIdentifier,
  parseWalletNetworkHash,
  WalletProviderError,
} from "@thruputchain/client/provider";

import {
  IS_LOCALNET_AVAILABLE,
  isCustomNetworkId,
  isThruputNetworkId,
  MAX_CUSTOM_NETWORK_NAME,
  MAX_CUSTOM_NETWORKS,
  parseThruputRpcUrl,
  THRUPUT_NETWORKS,
  ThruputNetwork,
  thruputNetworkInfo,
  type ThruputCustomNetwork,
  type ThruputNetworkId,
} from "thruput/networks";
import type {
  ThruputState,
  ThruputUiResult,
  ThruputUiAction,
} from "thruput/types";

import { isUnresolved, store } from "../context";
import { type ThruputStorage, trustedFuturenetHash } from "../storage";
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
  customNetworks: value.data.customNetworks ?? [],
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

/**
 * The hash that the wallet trusts for a network. After a reset, it is the
 * hash that the user confirmed.
 */
const pinnedHash = (network: ThruputNetworkId, data: ThruputStorage) => {
  if (isCustomNetworkId(network))
    return data.customNetworks?.find((item) => item.id === network)
      ?.networkHash;
  if (network === ThruputNetwork.FUTURENET) return trustedFuturenetHash(data);
  if (network === ThruputNetwork.LOCALNET && !IS_LOCALNET_AVAILABLE)
    return undefined;
  return THRUPUT_NETWORKS[network]?.networkHash;
};

/** Makes `network` the selected network. Old approvals and sessions end. */
const selectNetwork = async (
  network: ThruputNetworkId,
  networkHash: string,
  change: (next: ThruputStorage) => void = () => {},
) => {
  clearVerifiedThruputClients();
  invalidate();
  await store.update((next) => {
    // Futurenet's hash is trusted while it is selected. Keep it when the
    // wallet leaves Futurenet, also for a reset from before futurenetHash.
    if (next.network === ThruputNetwork.FUTURENET) {
      if (next.networkHash === THRUPUT_NETWORKS.futurenet.networkHash)
        delete next.futurenetHash;
      else next.futurenetHash = next.networkHash;
    }
    change(next);
    next.network = network;
    next.networkHash = networkHash;
    next.approvals = [];
  });
  await publish();
};

/** Futurenet and custom networks can reset. Localnet cannot. */
const canReset = (network: ThruputNetworkId) =>
  network === ThruputNetwork.FUTURENET || isCustomNetworkId(network);

const isIdentityChange = (error: unknown) =>
  error instanceof WalletProviderError && error.code === 4901;

/**
 * Selects a network. A network that can reset is selected also when its RPC
 * reports a new identity. The wallet keeps the old pinned hash, so every
 * request fails until the user confirms the reset on Home.
 */
export const changeNetwork = async ({ message, value }: SessionRequest) => {
  const network = requestText(message.network);
  const customNetworks = value.data.customNetworks ?? [];
  const networkHash = isThruputNetworkId(network)
    ? pinnedHash(network, value.data)
    : undefined;
  if (!isThruputNetworkId(network) || !networkHash)
    throw new WalletProviderError(-32602, "Unsupported network");
  clearVerifiedThruputClients();
  try {
    await connectThruput({ network, networkHash, customNetworks });
  } catch (error) {
    if (!(canReset(network) && isIdentityChange(error))) throw error;
  }
  await assertCurrent(value.epoch);
  await selectNetwork(network, networkHash);
  return null;
};

/**
 * Futurenet and custom networks can reset. The user confirms before the
 * wallet trusts the new network identity. Approvals and connections for the
 * old identity end.
 */
export const resetNetwork = async ({ value }: SessionRequest) => {
  const { network } = value.data;
  const info = thruputNetworkInfo(network, value.data.customNetworks);
  if (!info || !canReset(network))
    throw new WalletProviderError(-32602, "Unsupported network");
  const networkHash = await readThruputNetworkHash(info.rpcUrl);
  await assertCurrent(value.epoch);
  if (networkHash === value.data.networkHash) return networkHash;
  await selectNetwork(network, networkHash, (next) => {
    if (network === ThruputNetwork.FUTURENET) next.futurenetHash = networkHash;
    const custom = next.customNetworks?.find((item) => item.id === network);
    if (custom) custom.networkHash = networkHash;
  });
  return networkHash;
};

const requireRpcUrl = (input: unknown) => {
  const rpcUrl = parseThruputRpcUrl(requestText(input, 2048));
  if (!rpcUrl) throw new WalletProviderError(-32602, "Invalid RPC URL");
  return rpcUrl;
};

/**
 * Reads the network hash of an RPC, so the user can confirm it. The popup
 * gets the host permission first.
 */
export const probeNetwork = async ({ message }: SessionRequest) => {
  const rpcUrl = requireRpcUrl(message.rpcUrl);
  try {
    return { rpcUrl, networkHash: await readThruputNetworkHash(rpcUrl) };
  } catch (error) {
    if (error instanceof WalletProviderError) throw error;
    throw new WalletProviderError(4900, "Could not reach this RPC");
  }
};

/**
 * Adds a network with the hash that the user confirmed, and selects it. The
 * RPC must still report that hash.
 */
export const addNetwork = async ({
  message,
  value,
}: SessionRequest): Promise<ThruputCustomNetwork> => {
  const name = requestText(message.name, MAX_CUSTOM_NETWORK_NAME).trim();
  if (!name) throw new WalletProviderError(-32602, "Enter a network name");
  const rpcUrl = requireRpcUrl(message.rpcUrl);
  const confirmed = parseWalletNetworkHash(message.networkHash);
  const existing = value.data.customNetworks ?? [];
  if (existing.length >= MAX_CUSTOM_NETWORKS)
    throw new WalletProviderError(-32602, "Network limit reached");
  if (
    existing.some((item) => item.rpcUrl === rpcUrl) ||
    Object.values(THRUPUT_NETWORKS).some((item) => item.rpcUrl === rpcUrl)
  )
    throw new WalletProviderError(-32602, "Network already added");
  if ((await readThruputNetworkHash(rpcUrl)) !== confirmed)
    throw new WalletProviderError(4901, "Thruput network identity changed");
  await assertCurrent(value.epoch);
  const network: ThruputCustomNetwork = {
    id: `custom:${crypto.randomUUID()}`,
    name,
    rpcUrl,
    networkHash: confirmed,
  };
  await selectNetwork(network.id, network.networkHash, (next) => {
    next.customNetworks = [...(next.customNetworks ?? []), network];
  });
  return network;
};

/** Removes a custom network. If it is selected, Futurenet is selected. */
export const removeNetwork = async ({ message, value }: SessionRequest) => {
  const id = requestText(message.network);
  if (!value.data.customNetworks?.some((item) => item.id === id))
    throw new WalletProviderError(-32602, "Unsupported network");
  // Only this network's RPC can resolve its unresolved transfers.
  if (
    value.data.outgoing.some(
      (record) => record.network === id && isUnresolved(record),
    )
  )
    throw new WalletProviderError(
      -32002,
      "Check the unresolved transfers on this network first",
    );
  const remove = (next: ThruputStorage) => {
    next.customNetworks = next.customNetworks?.filter((item) => item.id !== id);
  };
  if (value.data.network === id) {
    await selectNetwork(
      ThruputNetwork.FUTURENET,
      trustedFuturenetHash(value.data),
      remove,
    );
  } else {
    await store.update(remove);
  }
  return null;
};
