import { HOG_TOKEN, THRUPUT_NETWORKS } from "thruput/networks";
import type { ThruputStorage } from "./storage";

/**
 * The native token, the network's known tokens, and the tokens that the user
 * added. User metadata replaces known metadata. Native metadata never changes.
 */
export const trackedThruputTokens = (data: ThruputStorage) => [
  HOG_TOKEN,
  ...new Map(
    [
      ...THRUPUT_NETWORKS[data.network].tokens,
      ...(data.tokens[data.networkHash] || []),
    ]
      .filter((token) => token.address !== HOG_TOKEN.address)
      .map((token) => [token.address, token] as const),
  ).values(),
];
