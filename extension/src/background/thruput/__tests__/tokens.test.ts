import { toBase58 } from "@thruputchain/client";
import { HOG_TOKEN, THRUPUT_NETWORKS } from "thruput/networks";
import { defaultThruputStorage, parseThruputStorage } from "../storage";
import { trackedThruputTokens } from "../tokens";

const address = (n: number) => toBase58(new Uint8Array(32).fill(n));

describe("tracked Thruput tokens", () => {
  it("tracks only the native token on a new wallet", () => {
    expect(trackedThruputTokens(defaultThruputStorage())).toEqual([HOG_TOKEN]);
  });

  it("adds the user's tokens for the current network and keeps native metadata", () => {
    const data = defaultThruputStorage();
    const custom = { address: address(10), symbol: "MINE", decimals: 6 };
    data.tokens[data.networkHash] = [{ ...HOG_TOKEN, symbol: "Wrong" }, custom];
    data.tokens[address(20)] = [
      { address: address(30), symbol: "OTHER", decimals: 6 },
    ];
    expect(trackedThruputTokens(data)).toEqual([HOG_TOKEN, custom]);
  });

  it("drops records from the removed swap feature", () => {
    const data = parseThruputStorage({
      ...defaultThruputStorage(),
      swaps: [],
      discoveredTokens: { [THRUPUT_NETWORKS.futurenet.networkHash]: [] },
    });
    expect(data).not.toHaveProperty("swaps");
    expect(data).not.toHaveProperty("discoveredTokens");
  });
});
