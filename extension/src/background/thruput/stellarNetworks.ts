import {
  DEFAULT_NETWORKS,
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
  type NetworkDetails,
} from "@shared/constants/stellar";
import { NETWORK_ID, NETWORKS_LIST_ID } from "constants/localStorageTypes";

import type { DataStorageAccess } from "background/helpers/dataStorageAccess";

/**
 * Thruput Varial supports Stellar Testnet and Futurenet only. Users who want
 * Stellar Mainnet use Varial. The wallet must never select Mainnet: Varial
 * then refuses every Mainnet signing request, because it is on another
 * network.
 */
export const MAINNET_NOT_SUPPORTED =
  "Thruput Varial supports Stellar Testnet and Futurenet. Use Varial for Mainnet.";

export const isStellarMainnet = (network?: Partial<NetworkDetails>) =>
  network?.networkPassphrase === MAINNET_NETWORK_DETAILS.networkPassphrase;

const builtInKey = (network: NetworkDetails) =>
  `${network.networkName}\n${network.networkPassphrase}`;
const BUILT_IN_KEYS = new Set(DEFAULT_NETWORKS.map(builtInKey));

/**
 * The saved network list without Mainnet. A built-in test network appears
 * once: Varial's experimental mode writes Futurenet over the first entry,
 * which would repeat it. A built-in network is added when the list has none
 * with its name. A custom network is never dropped, also when it uses a
 * built-in name.
 */
export const testNetworksOnly = (list: NetworkDetails[]) => {
  const seen = new Set<string>();
  const kept = list.filter((network) => {
    if (isStellarMainnet(network)) return false;
    const key = builtInKey(network);
    if (!BUILT_IN_KEYS.has(key)) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const missing = DEFAULT_NETWORKS.filter(
    (network) => !kept.some((item) => item.networkName === network.networkName),
  );
  return [...missing, ...kept];
};

const guardValue = (key: string, value: unknown) => {
  if (key === NETWORK_ID && isStellarMainnet(value as NetworkDetails))
    return TESTNET_NETWORK_DETAILS;
  if (key === NETWORKS_LIST_ID && Array.isArray(value))
    return testNetworksOnly(value);
  return value;
};

/**
 * Keeps Mainnet out of the saved Stellar network and network list, for reads
 * and for writes. Varial falls back to Mainnet in several places, for example
 * when experimental mode is turned off; those writes select Testnet instead.
 */
export const withTestNetworksOnly = (
  store: DataStorageAccess,
): DataStorageAccess => ({
  ...store,
  getItem: async (key) => guardValue(key, await store.getItem(key)),
  setItem: (key, value) => store.setItem(key, guardValue(key, value)),
});

/** Rewrites a saved Mainnet selection once, when the worker starts. */
export const migrateToTestNetworks = async (store: DataStorageAccess) => {
  for (const key of [NETWORK_ID, NETWORKS_LIST_ID]) {
    const value = await store.getItem(key);
    if (value !== undefined) await store.setItem(key, value);
  }
};
