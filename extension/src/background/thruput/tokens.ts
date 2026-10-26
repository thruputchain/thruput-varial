import { HOG_TOKEN, type ThruputNetworkSelection } from "thruput/networks";
import type { SwapDeployment } from "thruput/swap/types";
import { loadSwapDeployments } from "./swapDiscovery";
import { type ThruputStorage, type ThruputStore } from "./storage";

/** Manual metadata takes precedence; native metadata is never overridden. */
export const trackedThruputTokens = (data: ThruputStorage) => [
  HOG_TOKEN,
  ...new Map(
    [
      ...(data.discoveredTokens?.[data.networkHash] || []),
      ...(data.tokens[data.networkHash] || []),
    ]
      .filter((token) => token.address !== HOG_TOKEN.address)
      .map((token) => [token.address, token] as const),
  ).values(),
];

/** Keep discovered assets across pool removal, RPC failure, and worker restarts. */
export const refreshThruputTokens = async (
  store: ThruputStore,
  selection: ThruputNetworkSelection,
  guard: () => void,
  discover = loadSwapDeployments,
): Promise<ThruputStorage> => {
  let pools: SwapDeployment[];
  try {
    pools = await discover(selection);
  } catch {
    // Discovery must not prevent access to native or previously tracked assets.
    return store.read();
  }
  const current = await store.read();
  guard();
  const known = new Map(
    (current.discoveredTokens?.[selection.networkHash] || []).map((token) => [
      token.address,
      token,
    ]),
  );
  const added = new Map(
    pools
      .flatMap((pool) => pool.tokens)
      .filter(
        (token) =>
          token.address !== HOG_TOKEN.address &&
          (known.get(token.address)?.symbol !== token.symbol ||
            known.get(token.address)?.decimals !== token.decimals),
      )
      .map((token) => [token.address, token] as const),
  );
  if (!added.size) return current;
  return store.update((next) => {
    guard();
    const catalog = (next.discoveredTokens ||= {});
    const tokens = (catalog[selection.networkHash] ||= []);
    for (const token of added.values()) {
      const index = tokens.findIndex(
        (existing) => existing.address === token.address,
      );
      if (index === -1) tokens.push(token);
      else tokens[index] = token;
    }
  });
};
