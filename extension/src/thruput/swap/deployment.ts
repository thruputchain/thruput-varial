import {
  parseWalletHex32,
  parseWalletNetworkHash,
} from "@groundhogchain/client/provider";
import {
  HOG_TOKEN,
  ThruputNetwork,
  type ThruputNetworkSelection,
} from "../networks";
import type { SwapDeployment } from "./types";

declare const THRUPUT_SWAP_DEPLOYMENT: unknown;

export const parseSwapDeployment = (raw: unknown): SwapDeployment => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Invalid swap deployment");
  const data = raw as SwapDeployment;
  if (
    data.version !== 1 ||
    data.network !== ThruputNetwork.LOCALNET ||
    !Array.isArray(data.tokens) ||
    data.tokens.length !== 2
  )
    throw new Error("Invalid swap deployment");
  parseWalletNetworkHash(data.networkHash);
  for (const address of [data.factory, data.router, data.handler, data.driver])
    parseWalletHex32(address);
  for (const token of data.tokens) {
    parseWalletHex32(token.address);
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
  if (data.tokens[0].address >= data.tokens[1].address)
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

export const getSwapDeployment = (
  selection: ThruputNetworkSelection,
): SwapDeployment | null => {
  if (
    typeof THRUPUT_SWAP_DEPLOYMENT === "undefined" ||
    THRUPUT_SWAP_DEPLOYMENT === null
  )
    return null;
  const deployment = parseSwapDeployment(THRUPUT_SWAP_DEPLOYMENT);
  return selection.network === deployment.network &&
    selection.networkHash === deployment.networkHash
    ? deployment
    : null;
};
