import {
  addressFromBase58,
  toBase58,
  type CoreThruputClient,
} from "@thruputchain/client";
import { ThruputNetwork, type ThruputNetworkSelection } from "thruput/networks";
import {
  FUTURENET_SWAP_FACTORY,
  getSwapDeployments,
  parseSwapDeployment,
} from "thruput/swap/deployment";
import { SwapFactory } from "thruput/swap/generated/swap-factory";
import { ERC20Metadata } from "thruput/swap/generated/erc20";
import type { SwapDeployment } from "thruput/swap/types";
import { connectThruput, waitForThruputRead } from "./network";
import { swapViewValue, verifySwapFactory } from "./swapChain";

const CACHE_MS = 30_000;
const MAX_POOLS = 128;
const READ_CONCURRENCY = 4;

const tokenDecimals = (value: bigint | null) => {
  if (value === null) throw new Error("Invalid swap token");
  return Number(value);
};

/** Enumerate current contract state, independent of retained event history. */
export const discoverSwapPools = async (
  client: CoreThruputClient,
  factory: Pick<
    SwapDeployment,
    "network" | "networkHash" | "factory" | "router"
  >,
): Promise<SwapDeployment[]> => {
  await verifySwapFactory(client, factory);
  const address = addressFromBase58(factory.factory);
  const count = await SwapFactory.v0_1.allPairsLength.view({ client, address });
  if (count.value < 0n || count.value > BigInt(MAX_POOLS))
    throw new Error("Swap factory pool limit exceeded");
  const pools: SwapDeployment[] = [];
  const pairs = new Set<string>();
  const metadata = new Map<string, string>();
  for (
    let offset = 0;
    offset < Number(count.value);
    offset += READ_CONCURRENCY
  ) {
    const batch = await Promise.all(
      Array.from(
        { length: Math.min(READ_CONCURRENCY, Number(count.value) - offset) },
        async (_, index) => {
          const pair = await waitForThruputRead(() =>
            SwapFactory.v0_1.pairAt.view({
              client,
              address,
              args: { index: BigInt(offset + index) },
              minStateBlockHeight: count.stateBlockHeight,
            }),
          );
          if (!pair.value) throw new Error("Swap factory pair is unavailable");
          const [tokenA, tokenB] = pair.value;
          const args = { tokenA, tokenB };
          const read = await waitForThruputRead(() =>
            client.readViews({
              minStateBlockHeight: pair.stateBlockHeight,
              calls: [
                SwapFactory.v0_1.getPair.viewRequest({ address, args }),
                SwapFactory.v0_1.poolAddresses.viewRequest({ address, args }),
                ERC20Metadata.v0_1.symbol.viewRequest({ address: tokenA }),
                ERC20Metadata.v0_1.decimals.viewRequest({ address: tokenA }),
                ERC20Metadata.v0_1.symbol.viewRequest({ address: tokenB }),
                ERC20Metadata.v0_1.decimals.viewRequest({ address: tokenB }),
              ] as const,
            }),
          );
          const handler = swapViewValue(read.results[0]);
          const pool = swapViewValue(read.results[1]);
          if (!handler || toBase58(handler) !== toBase58(pool.handler))
            throw new Error("Swap factory pool does not match its pair");
          return parseSwapDeployment({
            version: 1,
            ...factory,
            handler: toBase58(pool.handler),
            driver: toBase58(pool.driver),
            tokens: [
              {
                address: toBase58(tokenA),
                symbol: swapViewValue(read.results[2]),
                decimals: tokenDecimals(swapViewValue(read.results[3])),
              },
              {
                address: toBase58(tokenB),
                symbol: swapViewValue(read.results[4]),
                decimals: tokenDecimals(swapViewValue(read.results[5])),
              },
            ],
          });
        },
      ),
    );
    for (const pool of batch) {
      const key = JSON.stringify(pool.tokens.map((token) => token.address));
      if (pairs.has(key)) throw new Error("Duplicate swap pair");
      pairs.add(key);
      for (const token of pool.tokens) {
        const value = JSON.stringify([token.symbol, token.decimals]);
        if (
          metadata.has(token.address) &&
          metadata.get(token.address) !== value
        )
          throw new Error("Conflicting swap token metadata");
        metadata.set(token.address, value);
      }
      pools.push(pool);
    }
  }
  return pools;
};

/** Cache public discovery only. Quotes and signing still verify live pool state. */
export class SwapDiscovery {
  private cached?: { pools: SwapDeployment[]; expiresAt: number };
  private pending?: Promise<SwapDeployment[]>;

  constructor(
    private readonly connect = connectThruput,
    private readonly discover = discoverSwapPools,
  ) {}

  async deployments(
    selection: ThruputNetworkSelection,
  ): Promise<SwapDeployment[]> {
    if (selection.network !== ThruputNetwork.FUTURENET)
      return getSwapDeployments(selection);
    if (selection.networkHash !== FUTURENET_SWAP_FACTORY.networkHash)
      throw new Error("Thruput network identity changed");
    if (this.cached && this.cached.expiresAt > Date.now())
      return structuredClone(this.cached.pools);
    if (!this.pending) {
      this.pending = this.connect(selection)
        .then((client) => this.discover(client, FUTURENET_SWAP_FACTORY))
        .then((pools) => {
          this.cached = {
            pools: structuredClone(pools),
            expiresAt: Date.now() + CACHE_MS,
          };
          return pools;
        })
        .finally(() => {
          this.pending = undefined;
        });
    }
    return structuredClone(await this.pending);
  }
}

const discovery = new SwapDiscovery();
export const loadSwapDeployments = (selection: ThruputNetworkSelection) =>
  discovery.deployments(selection);
