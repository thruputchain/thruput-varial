import {
  FUTURENET_NETWORK_DETAILS,
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
  type NetworkDetails,
} from "@shared/constants/stellar";
import { NETWORK_ID, NETWORKS_LIST_ID } from "constants/localStorageTypes";
import type { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { addCustomNetwork } from "background/messageListener/handlers/addCustomNetwork";
import { editCustomNetwork } from "background/messageListener/handlers/editCustomNetwork";

import {
  MAINNET_NOT_SUPPORTED,
  migrateToTestNetworks,
  withTestNetworksOnly,
} from "../stellarNetworks";

const custom: NetworkDetails = {
  network: "STANDALONE",
  networkName: "Local",
  networkUrl: "http://localhost:8000",
  networkPassphrase: "Standalone Network ; February 2017",
};

const memoryStore = (initial: Record<string, unknown> = {}) => {
  const data: Record<string, unknown> = { ...initial };
  const raw: DataStorageAccess = {
    getItem: async (key) => data[key],
    setItem: async (key, value) => {
      data[key] = value;
    },
    clear: async () => {},
    remove: async () => {},
    getAllKeys: async () => Object.keys(data),
  };
  return { data, store: withTestNetworksOnly(raw) };
};

const names = (list: NetworkDetails[]) => list.map((item) => item.networkName);

describe("Stellar test networks only", () => {
  it("reads a saved Mainnet selection as Testnet", async () => {
    const { store } = memoryStore({ [NETWORK_ID]: MAINNET_NETWORK_DETAILS });
    expect(await store.getItem(NETWORK_ID)).toEqual(TESTNET_NETWORK_DETAILS);
  });

  it("reads the list without Mainnet, with the built-in test networks", async () => {
    const { store } = memoryStore({
      [NETWORKS_LIST_ID]: [MAINNET_NETWORK_DETAILS, custom],
    });
    expect(names(await store.getItem(NETWORKS_LIST_ID))).toEqual([
      TESTNET_NETWORK_DETAILS.networkName,
      FUTURENET_NETWORK_DETAILS.networkName,
      custom.networkName,
    ]);
  });

  it("selects Testnet when Varial falls back to Mainnet", async () => {
    // Turning off experimental mode writes Mainnet into both keys.
    const { store, data } = memoryStore();
    await store.setItem(NETWORK_ID, MAINNET_NETWORK_DETAILS);
    await store.setItem(NETWORKS_LIST_ID, [
      MAINNET_NETWORK_DETAILS,
      FUTURENET_NETWORK_DETAILS,
    ]);
    expect(data[NETWORK_ID]).toEqual(TESTNET_NETWORK_DETAILS);
    expect(names(data[NETWORKS_LIST_ID] as NetworkDetails[])).toEqual([
      TESTNET_NETWORK_DETAILS.networkName,
      FUTURENET_NETWORK_DETAILS.networkName,
    ]);
  });

  it("keeps one copy of each built-in network across experimental mode", async () => {
    const { store, data } = memoryStore({
      [NETWORKS_LIST_ID]: [TESTNET_NETWORK_DETAILS, FUTURENET_NETWORK_DETAILS],
    });
    for (let cycle = 0; cycle < 3; cycle++) {
      // Varial replaces the first entry: Futurenet on enable, Mainnet on disable.
      for (const first of [
        FUTURENET_NETWORK_DETAILS,
        MAINNET_NETWORK_DETAILS,
      ]) {
        const list = [...(await store.getItem(NETWORKS_LIST_ID))];
        list.splice(0, 1, first);
        await store.setItem(NETWORKS_LIST_ID, list);
      }
    }
    expect(names(data[NETWORKS_LIST_ID] as NetworkDetails[])).toEqual([
      TESTNET_NETWORK_DETAILS.networkName,
      FUTURENET_NETWORK_DETAILS.networkName,
    ]);
  });

  it("keeps a custom network that uses a built-in name", async () => {
    const renamed = {
      ...custom,
      networkName: TESTNET_NETWORK_DETAILS.networkName,
    };
    const { store, data } = memoryStore();
    await store.setItem(NETWORKS_LIST_ID, [renamed]);
    expect(data[NETWORKS_LIST_ID]).toEqual([
      FUTURENET_NETWORK_DETAILS,
      renamed,
    ]);
  });

  it("leaves other keys and other networks alone", async () => {
    const { store } = memoryStore({ [NETWORK_ID]: custom, other: "value" });
    expect(await store.getItem(NETWORK_ID)).toEqual(custom);
    expect(await store.getItem("other")).toBe("value");
  });

  it("rewrites a saved Mainnet selection when the worker starts", async () => {
    const { store, data } = memoryStore({
      [NETWORK_ID]: MAINNET_NETWORK_DETAILS,
      [NETWORKS_LIST_ID]: [MAINNET_NETWORK_DETAILS, TESTNET_NETWORK_DETAILS],
    });
    await migrateToTestNetworks(store);
    expect(data[NETWORK_ID]).toEqual(TESTNET_NETWORK_DETAILS);
    expect(
      (data[NETWORKS_LIST_ID] as NetworkDetails[]).some(
        (item) =>
          item.networkPassphrase === MAINNET_NETWORK_DETAILS.networkPassphrase,
      ),
    ).toBe(false);
  });

  it("refuses a custom network with the Mainnet passphrase", async () => {
    const { store, data } = memoryStore({
      [NETWORKS_LIST_ID]: [TESTNET_NETWORK_DETAILS, FUTURENET_NETWORK_DETAILS],
    });
    const mainnetCopy = {
      ...custom,
      networkName: "My Mainnet",
      networkPassphrase: MAINNET_NETWORK_DETAILS.networkPassphrase,
    };
    expect(
      await addCustomNetwork({
        request: { networkDetails: mainnetCopy } as never,
        localStore: store,
      }),
    ).toEqual({ error: MAINNET_NOT_SUPPORTED });
    expect(
      await editCustomNetwork({
        request: { networkDetails: mainnetCopy, networkIndex: 1 } as never,
        localStore: store,
      }),
    ).toEqual({ error: MAINNET_NOT_SUPPORTED });
    expect(names(data[NETWORKS_LIST_ID] as NetworkDetails[])).toEqual([
      TESTNET_NETWORK_DETAILS.networkName,
      FUTURENET_NETWORK_DETAILS.networkName,
    ]);
  });
});
