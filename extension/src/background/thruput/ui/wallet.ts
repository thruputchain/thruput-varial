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
  // Connected pages learn that the selection ended their connection.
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

const requireNetworkName = (input: unknown) => {
  const name = requestText(input, MAX_CUSTOM_NETWORK_NAME).trim();
  if (!name) throw new WalletProviderError(-32602, "Enter a network name");
  return name;
};

/** Each RPC is one network: a built-in or one custom network. */
const assertNewRpcUrl = (
  rpcUrl: string,
  networks: ThruputCustomNetwork[],
  except?: string,
) => {
  if (
    networks.some((item) => item.id !== except && item.rpcUrl === rpcUrl) ||
    Object.values(THRUPUT_NETWORKS).some((item) => item.rpcUrl === rpcUrl)
  )
    throw new WalletProviderError(-32602, "Network already added");
};

const requireCustomNetwork = (data: ThruputStorage, input: unknown) => {
  const id = requestText(input);
  const network = data.customNetworks?.find((item) => item.id === id);
  if (!network) throw new WalletProviderError(-32602, "Unsupported network");
  return network;
};

/**
 * Adds a network with the hash that the user confirmed. The RPC must still
 * report that hash. The network is selected when the user asked for it.
 */
export const addNetwork = async ({
  message,
  value,
}: SessionRequest): Promise<ThruputCustomNetwork> => {
  const name = requireNetworkName(message.name);
  const rpcUrl = requireRpcUrl(message.rpcUrl);
  const confirmed = parseWalletNetworkHash(message.networkHash);
  if (typeof message.select !== "boolean")
    throw new WalletProviderError(-32602, "Invalid network selection");
  const existing = value.data.customNetworks ?? [];
  if (existing.length >= MAX_CUSTOM_NETWORKS)
    throw new WalletProviderError(-32602, "Network limit reached");
  assertNewRpcUrl(rpcUrl, existing);
  if ((await readThruputNetworkHash(rpcUrl)) !== confirmed)
    throw new WalletProviderError(4901, "Thruput network identity changed");
  await assertCurrent(value.epoch);
  const network: ThruputCustomNetwork = {
    id: `custom:${crypto.randomUUID()}`,
    name,
    rpcUrl,
    networkHash: confirmed,
  };
  const add = (next: ThruputStorage) => {
    next.customNetworks = [...(next.customNetworks ?? []), network];
  };
  if (message.select) {
    await selectNetwork(network.id, network.networkHash, add);
  } else {
    await store.update(add);
  }
  return network;
};

/**
 * Renames a custom network or moves it to another RPC. The network keeps its
 * identity: a new RPC must report the pinned hash, so the wallet learns
 * nothing new. An RPC of another network is refused; the user adds it as a
 * network of its own.
 */
export const editNetwork = async ({ message, value }: SessionRequest) => {
  const network = requireCustomNetwork(value.data, message.network);
  const name = requireNetworkName(message.name);
  const rpcUrl = requireRpcUrl(message.rpcUrl);
  const isMoving = rpcUrl !== network.rpcUrl;
  if (isMoving) {
    assertNewRpcUrl(rpcUrl, value.data.customNetworks ?? [], network.id);
    let networkHash: string;
    try {
      networkHash = await readThruputNetworkHash(rpcUrl);
    } catch (error) {
      if (error instanceof WalletProviderError) throw error;
      throw new WalletProviderError(4900, "Could not reach this RPC");
    }
    if (networkHash !== network.networkHash)
      throw new WalletProviderError(4901, "This RPC is a different network");
  }
  await assertCurrent(value.epoch);
  const edit = (next: ThruputStorage) => {
    const item = next.customNetworks?.find((entry) => entry.id === network.id);
    if (!item) throw new WalletProviderError(-32602, "Unsupported network");
    item.name = name;
    item.rpcUrl = rpcUrl;
  };
  // Work on the selected network used the old RPC. It ends, as for any
  // network change.
  if (isMoving && value.data.network === network.id) {
    await selectNetwork(network.id, value.data.networkHash, edit);
  } else {
    await store.update(edit);
  }
  return null;
};

/**
 * Removes a custom network. The selected network is in use: the user selects
 * another one first, as in Varial.
 */
export const removeNetwork = async ({ message, value }: SessionRequest) => {
  const { id } = requireCustomNetwork(value.data, message.network);
  if (value.data.network === id)
    throw new WalletProviderError(-32002, "Network is in use");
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
  await store.update((next) => {
    next.customNetworks = next.customNetworks?.filter((item) => item.id !== id);
  });
  return null;
};
