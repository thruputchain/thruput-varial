import { toBase58 } from "@thruputchain/client";
import { HOG_TOKEN, THRUPUT_NETWORKS, ThruputNetwork } from "thruput/networks";
import { defaultThruputStorage, parseThruputStorage } from "../storage";
import { trackedThruputTokens } from "../tokens";

const address = (n: number) => toBase58(new Uint8Array(32).fill(n));
const known = THRUPUT_NETWORKS.futurenet.tokens;

describe("tracked Thruput tokens", () => {
  it("lists the native token, then the known Futurenet tokens", () => {
    expect(trackedThruputTokens(defaultThruputStorage())).toEqual([
      HOG_TOKEN,
      ...known,
    ]);
  });

  it("adds user tokens and lets user metadata replace known metadata", () => {
    const data = defaultThruputStorage();
    const custom = { address: address(10), symbol: "MINE", decimals: 6 };
    data.tokens[data.networkHash] = [
      { ...known[0], symbol: "Renamed" },
      { ...HOG_TOKEN, symbol: "Wrong" },
      custom,
    ];
    const tokens = trackedThruputTokens(data);
    expect(tokens[0]).toEqual(HOG_TOKEN);
    expect(tokens).toContainEqual({ ...known[0], symbol: "Renamed" });
    expect(tokens).toContainEqual(custom);
    expect(tokens).toHaveLength(1 + known.length + 1);
  });

  it("has no known tokens on Localnet", () => {
    const data = parseThruputStorage({
      ...defaultThruputStorage(),
      network: ThruputNetwork.LOCALNET,
      networkHash: THRUPUT_NETWORKS.localnet.networkHash,
    });
    expect(trackedThruputTokens(data)).toEqual([HOG_TOKEN]);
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
