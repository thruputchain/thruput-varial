import { toBase58 } from "@thruputchain/client";
import { HOG_TOKEN, ThruputNetwork } from "thruput/networks";
import { FUTURENET_SWAP_FACTORY } from "thruput/swap/deployment";
import type { SwapDeployment } from "thruput/swap/types";
import {
  defaultThruputStorage,
  ThruputStore,
  parseThruputStorage,
} from "../storage";
import { refreshThruputTokens, trackedThruputTokens } from "../tokens";

const address = (n: number) => toBase58(new Uint8Array(32).fill(n));
const tokenA = { address: address(10), symbol: "TEST", decimals: 6 };
const tokenB = { address: address(20), symbol: "TEST", decimals: 6 };
const pool: SwapDeployment = {
  version: 1,
  ...FUTURENET_SWAP_FACTORY,
  handler: address(30),
  driver: address(31),
  tokens: [tokenA, tokenB],
};
const fixture = () => {
  let data = defaultThruputStorage();
  const write = jest.fn(async (next) => {
    data = structuredClone(next);
  });
  const store = new ThruputStore({ read: async () => data, write });
  const discover = jest.fn(async () => [pool]);
  const refresh = (guard = () => {}) =>
    refreshThruputTokens(store, FUTURENET_SWAP_FACTORY, guard, discover);
  return { store, write, discover, refresh };
};

describe("pool token catalog", () => {
  it("merges native, manual, and discovered tokens by address, preserving manual capacity and metadata", async () => {
    const f = fixture();
    await f.store.update((data) => {
      data.tokens[data.networkHash] = [
        { ...tokenA, symbol: "Manual" },
        { ...HOG_TOKEN, symbol: "Wrong" },
      ];
    });
    const data = await f.refresh();
    expect(trackedThruputTokens(data)).toEqual([
      HOG_TOKEN,
      { ...tokenA, symbol: "Manual" },
      tokenB,
    ]);
    expect(data.tokens[data.networkHash]).toHaveLength(2);
    expect(data.discoveredTokens?.[data.networkHash]).toEqual([tokenA, tokenB]);
    f.write.mockClear();
    await f.refresh();
    expect(f.write).not.toHaveBeenCalled();
  });

  it("keeps discovered tokens through failures, empty catalogs, and a new store instance", async () => {
    const f = fixture();
    await f.refresh();
    f.discover.mockRejectedValueOnce(new Error("RPC unavailable"));
    expect(trackedThruputTokens(await f.refresh())).toEqual([
      HOG_TOKEN,
      tokenA,
      tokenB,
    ]);
    f.discover.mockResolvedValue([]);
    const data = await f.refresh();
    const restarted = new ThruputStore({
      read: async () => structuredClone(data),
      write: async () => {},
    });
    expect(trackedThruputTokens(await restarted.read())).toEqual([
      HOG_TOKEN,
      tokenA,
      tokenB,
    ]);
  });

  it("deduplicates shared pool tokens under concurrent refresh and refreshes metadata", async () => {
    const f = fixture();
    f.discover.mockResolvedValue([pool, pool]);
    await Promise.all([f.refresh(), f.refresh()]);
    expect(trackedThruputTokens(await f.store.read())).toHaveLength(3);
    f.discover.mockResolvedValue([
      { ...pool, tokens: [{ ...tokenA, symbol: "Updated" }, tokenB] },
    ]);
    expect(trackedThruputTokens(await f.refresh())[1].symbol).toBe("Updated");
  });

  it("scopes assets by network and rejects persistence after a wallet session change", async () => {
    const f = fixture();
    await expect(
      f.refresh(() => {
        throw new Error("Session changed");
      }),
    ).rejects.toThrow("Session changed");
    expect(f.write).not.toHaveBeenCalled();
    await f.refresh();
    await f.store.update((data) => {
      data.network = ThruputNetwork.LOCALNET;
      data.networkHash = address(99);
    });
    expect(trackedThruputTokens(await f.store.read())).toEqual([HOG_TOKEN]);
  });

  it("accepts older storage and validates discovered token metadata", () => {
    const data = defaultThruputStorage();
    expect(parseThruputStorage(data).discoveredTokens).toBeUndefined();
    data.discoveredTokens = {
      [data.networkHash]: [{ ...tokenA, decimals: -1 }],
    };
    expect(() => parseThruputStorage(data)).toThrow("metadata");
  });
});
