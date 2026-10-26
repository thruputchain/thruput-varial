import {
  parseWalletIdentifier,
  parseWalletNetworkHash,
} from "@thruputchain/client/provider";
import { addressFromBase58 } from "@thruputchain/client";
import {
  HOG_TOKEN,
  THRUPUT_NETWORKS,
  ThruputNetwork,
  type ThruputNetworkSelection,
} from "../networks";
import type { SwapDeployment } from "./types";

declare const THRUPUT_SWAP_DEPLOYMENT: unknown;

// Pool addresses and token metadata come from this factory's on-chain catalog.
export const FUTURENET_SWAP_FACTORY = {
  network: ThruputNetwork.FUTURENET,
  networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
  factory: "HCBLczLgfXv6fwqCPCeHTGK8xpBLzSBcgVC5zAYdFHQv",
  router: "5aBkiRuFiDADVgxqf1JJnJ9v2LQNUvDFfD9pgqcHbBCs",
} as const;

export const parseSwapDeployment = (raw: unknown): SwapDeployment => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Invalid swap deployment");
  const data = raw as SwapDeployment;
  if (
    data.version !== 1 ||
    !Object.values(ThruputNetwork).includes(data.network) ||
    !Array.isArray(data.tokens) ||
    data.tokens.length !== 2
  )
    throw new Error("Invalid swap deployment");
  parseWalletNetworkHash(data.networkHash);
  for (const address of [data.factory, data.router, data.handler, data.driver])
    parseWalletIdentifier(address);
  for (const token of data.tokens) {
    parseWalletIdentifier(token.address);
    if (
      token.address === HOG_TOKEN.address ||
      typeof token.symbol !== "string" ||
      !token.symbol.length ||
      token.symbol.length > 32 ||
      !Number.isInteger(token.decimals) ||
      token.decimals < 0 ||
      token.decimals > 18
    )
      throw new Error("Invalid swap token");
  }
  const left = addressFromBase58(data.tokens[0].address);
  const right = addressFromBase58(data.tokens[1].address);
  const different = left.findIndex((byte, index) => byte !== right[index]);
  if (different === -1 || left[different] > right[different])
    throw new Error("Swap tokens must be distinct and ordered");
  return structuredClone(data);
};

export const swapDeploymentKey = (deployment: SwapDeployment) =>
  JSON.stringify([
    deployment.version,
    deployment.network,
    deployment.networkHash,
    deployment.factory,
    deployment.router,
    deployment.handler,
    deployment.driver,
    deployment.tokens.map((token) => [
      token.address,
      token.symbol,
      token.decimals,
    ]),
  ]);

export const parseSwapCatalog = (raw: unknown): SwapDeployment[] => {
  const catalog = raw as { version?: number; pools?: unknown[] } | null;
  if (catalog?.version === 1) return [parseSwapDeployment(raw)];
  if (
    !catalog ||
    catalog.version !== 2 ||
    !Array.isArray(catalog.pools) ||
    !catalog.pools.length ||
    catalog.pools.length > 16
  )
    throw new Error("Invalid swap pool catalog");
  const pools = catalog.pools.map(parseSwapDeployment);
  const pairs = new Set<string>();
  const tokens = new Map<string, string>();
  for (const pool of pools) {
    const pair = JSON.stringify([
      pool.networkHash,
      ...pool.tokens.map((token) => token.address),
    ]);
    if (pairs.has(pair)) throw new Error("Duplicate swap pair");
    pairs.add(pair);
    for (const token of pool.tokens) {
      const key = `${pool.networkHash}:${token.address}`;
      const metadata = JSON.stringify([token.symbol, token.decimals]);
      if (tokens.has(key) && tokens.get(key) !== metadata)
        throw new Error("Conflicting swap token metadata");
      tokens.set(key, metadata);
    }
  }
  return pools;
};

export const getSwapDeployments = (
  selection: ThruputNetworkSelection,
): SwapDeployment[] => {
  if (
    typeof THRUPUT_SWAP_DEPLOYMENT === "undefined" ||
    THRUPUT_SWAP_DEPLOYMENT === null
  )
    return [];
  return parseSwapCatalog(THRUPUT_SWAP_DEPLOYMENT).filter(
    (deployment) =>
      selection.network === deployment.network &&
      selection.networkHash === deployment.networkHash,
  );
};
