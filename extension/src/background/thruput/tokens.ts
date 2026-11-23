import { HOG_TOKEN } from "thruput/networks";
import type { ThruputStorage } from "./storage";

/** The native token, then the tokens that the user added on this network. */
export const trackedThruputTokens = (data: ThruputStorage) => [
  HOG_TOKEN,
  ...(data.tokens[data.networkHash] || []).filter(
    (token) => token.address !== HOG_TOKEN.address,
  ),
];
