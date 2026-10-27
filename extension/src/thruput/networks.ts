export enum ThruputNetwork {
  FUTURENET = "futurenet",
  LOCALNET = "localnet",
}

export const THRUPUT_NETWORKS = {
  [ThruputNetwork.FUTURENET]: {
    name: "Thruput Futurenet",
    rpcUrl: "https://rpc.thruput.network",
    networkHash: "DFizVugYrvktaiKivvCx2P1ApArLuyYmH6vN3HN7FcNT",
  },
  [ThruputNetwork.LOCALNET]: {
    name: "Thruput Localnet",
    rpcUrl: process.env.THRUPUT_LOCAL_RPC_URL || "http://127.0.0.1:9545",
    networkHash: "11111111111111111111111111111111",
  },
} as const;

export const HOG_ADDRESS = "11111111111111111111111111111112";

export interface ThruputNetworkSelection {
  network: ThruputNetwork;
  networkHash: string;
}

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

export const thruputScope = (networkHash: string, address: string) =>
  JSON.stringify(["thruput", networkHash, address]);
