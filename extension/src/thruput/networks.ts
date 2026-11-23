import { FUTURENET_RPC_URL } from "@thruputchain/client";

export enum ThruputNetwork {
  FUTURENET = "futurenet",
  LOCALNET = "localnet",
}

// Webpack sets an empty URL in release builds, which turns Localnet off.
const LOCAL_RPC_URL =
  process.env.THRUPUT_LOCAL_RPC_URL ?? "http://127.0.0.1:9545";

/** Localnet is for development builds only. */
export const IS_LOCALNET_AVAILABLE = LOCAL_RPC_URL !== "";

export const HOG_ADDRESS = "11111111111111111111111111111112";

/** A network that the user added, for example a local node. */
export type ThruputCustomNetworkId = `custom:${string}`;

/** A built-in network or a custom network. */
export type ThruputNetworkId = ThruputNetwork | ThruputCustomNetworkId;

export interface ThruputNetworkSelection {
  network: ThruputNetworkId;
  networkHash: string;
}

export interface ThruputCustomNetwork {
  id: ThruputCustomNetworkId;
  name: string;
  rpcUrl: string;
  /** Pinned after the user confirmed it. */
  networkHash: string;
}

export const MAX_CUSTOM_NETWORKS = 16;
export const MAX_CUSTOM_NETWORK_NAME = 40;
/** The default RPC of a `thruput node`. */
export const LOCALNET_PRESET_URL = "http://127.0.0.1:9545";

const CUSTOM_NETWORK_ID = /^custom:[a-f0-9-]{36}$/;

export const isCustomNetworkId = (
  network: unknown,
): network is ThruputCustomNetworkId =>
  typeof network === "string" && CUSTOM_NETWORK_ID.test(network);

export const isThruputNetworkId = (
  network: unknown,
): network is ThruputNetworkId =>
  Object.values(ThruputNetwork).includes(network as ThruputNetwork) ||
  isCustomNetworkId(network);

// Plain HTTP only for a node on this computer.
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost"];

/**
 * Returns the RPC URL in a fixed form, or null. Remote RPCs must use HTTPS.
 * Plain HTTP is for a node on this computer only.
 */
export const parseThruputRpcUrl = (input: string): string | null => {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const isLoopback = LOOPBACK_HOSTS.includes(url.hostname);
  if (
    url.username ||
    url.password ||
    // Also an empty query or fragment, such as "https://rpc.example/?".
    /[?#]/.test(url.href) ||
    !(url.protocol === "https:" || (url.protocol === "http:" && isLoopback))
  )
    return null;
  // Remove all trailing slashes, so the result parses to itself.
  return url.href.replace(/\/+$/, "");
};

/**
 * The host permission pattern for an RPC URL. Chrome match patterns do not
 * include a port.
 */
export const rpcHostPermission = (rpcUrl: string) => {
  const url = new URL(rpcUrl);
  return `${url.protocol}//${url.hostname}/*`;
};

export interface ThruputToken {
  address: string;
  symbol: string;
  decimals: number;
}

export const HOG_TOKEN: ThruputToken = {
  address: HOG_ADDRESS,
  symbol: "HOG",
  decimals: 7,
};

/**
 * Test tokens that the Thruput example apps deploy on Futurenet. Their
 * addresses do not change when Futurenet resets. The wallet shows a known
 * token only when the account holds it.
 */
const FUTURENET_TOKENS: readonly ThruputToken[] = [
  {
    address: "BTrXCY8gpWRLDTa7WddV9xpGHWoFCDNXqMSptdLYMeyC",
    symbol: "tUSDC",
    decimals: 6,
  },
  {
    address: "Hmg75eDELx9bza3tKcjNbPn4uryWVp5P5fX5gQMK6dwN",
    symbol: "tUSDT",
    decimals: 6,
  },
  {
    address: "v9cCu48r8RUmMAP9JWW4nNXFvV3rRMuNxNuzY9MShsF",
    symbol: "tEURC",
    decimals: 6,
  },
  {
    address: "HmSYvxrTDZxkDRjaJryDAU1BKnB7mBugdxdCWrLmjQ2V",
    symbol: "tXLM",
    decimals: 7,
  },
  {
    address: "9cjQap5qbQkVCwfA1vdH5sgmi6Uq5T4HbFtSe1wy7282",
    symbol: "tBTC",
    decimals: 8,
  },
  {
    address: "4LvdpcmyZabP3W9U9ym4RVTWM3E8m4dc4uNC6dzxoLBN",
    symbol: "tETH",
    decimals: 8,
  },
  {
    address: "FpxLH33EQeax6Hzj2j9VTMNxB2nXfUCRb8yHBUWsrsv2",
    symbol: "tXAUM",
    decimals: 8,
  },
];

export const THRUPUT_NETWORKS = {
  [ThruputNetwork.FUTURENET]: {
    name: "Thruput Futurenet",
    rpcUrl: FUTURENET_RPC_URL,
    networkHash: "DFizVugYrvktaiKivvCx2P1ApArLuyYmH6vN3HN7FcNT",
    explorerUrl: "https://explorer.thruput.network",
    faucetUrl: "https://faucet.thruput.network",
    tokens: FUTURENET_TOKENS,
  },
  [ThruputNetwork.LOCALNET]: {
    name: "Thruput Localnet",
    rpcUrl: LOCAL_RPC_URL,
    networkHash: "11111111111111111111111111111111",
    explorerUrl: null,
    faucetUrl: null,
    tokens: [] as readonly ThruputToken[],
  },
} as const;

export const thruputScope = (networkHash: string, address: string) =>
  JSON.stringify(["thruput", networkHash, address]);

export interface ThruputNetworkInfo {
  name: string;
  rpcUrl: string;
  explorerUrl: string | null;
  faucetUrl: string | null;
  tokens: readonly ThruputToken[];
}

/** The details of a built-in or custom network, or undefined if unknown. */
export const thruputNetworkInfo = (
  network: ThruputNetworkId,
  customNetworks: readonly ThruputCustomNetwork[] = [],
): ThruputNetworkInfo | undefined => {
  if (!isCustomNetworkId(network)) return THRUPUT_NETWORKS[network];
  const custom = customNetworks.find((item) => item.id === network);
  return custom
    ? {
        name: custom.name,
        rpcUrl: custom.rpcUrl,
        explorerUrl: null,
        faucetUrl: null,
        tokens: [],
      }
    : undefined;
};
