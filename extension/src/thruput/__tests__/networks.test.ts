import {
  isThruputNetworkId,
  parseThruputRpcUrl,
  rpcHostPermission,
  thruputNetworkInfo,
  ThruputNetwork,
} from "../networks";

describe("custom Thruput networks", () => {
  it.each([
    ["https://rpc.example.com/", "https://rpc.example.com"],
    ["https://rpc.example.com/v1", "https://rpc.example.com/v1"],
    [" http://127.0.0.1:9545 ", "http://127.0.0.1:9545"],
    ["http://localhost:9545/", "http://localhost:9545"],
    ["https://rpc.example.com//", "https://rpc.example.com"],
    ["https://rpc.example.com/v1//", "https://rpc.example.com/v1"],
  ])("accepts %s", (input, expected) => {
    expect(parseThruputRpcUrl(input)).toBe(expected);
    // Storage checks that a saved URL parses to itself.
    expect(parseThruputRpcUrl(expected)).toBe(expected);
  });

  it.each([
    "http://rpc.example.com",
    "http://192.168.1.10:9545",
    "ws://127.0.0.1:9545",
    "https://user:pw@rpc.example.com",
    "https://rpc.example.com/?key=1",
    "https://rpc.example.com/?",
    "https://rpc.example.com/#",
    "not a url",
  ])("rejects %s", (input) => {
    expect(parseThruputRpcUrl(input)).toBeNull();
  });

  it("asks for a host permission without the port", () => {
    expect(rpcHostPermission("http://127.0.0.1:9545")).toBe(
      "http://127.0.0.1/*",
    );
  });

  it("knows built-in and well-formed custom network IDs", () => {
    expect(isThruputNetworkId(ThruputNetwork.FUTURENET)).toBe(true);
    expect(
      isThruputNetworkId("custom:00000000-0000-4000-8000-000000000000"),
    ).toBe(true);
    expect(isThruputNetworkId("custom:../x")).toBe(false);
    expect(isThruputNetworkId("mainnet")).toBe(false);
  });

  it("describes a custom network, and nothing for an unknown one", () => {
    const id = "custom:00000000-0000-4000-8000-000000000000" as const;
    const custom = [
      { id, name: "Local", rpcUrl: "http://127.0.0.1:9545", networkHash: "x" },
    ];
    expect(thruputNetworkInfo(id, custom)).toMatchObject({
      name: "Local",
      rpcUrl: "http://127.0.0.1:9545",
      explorerUrl: null,
      tokens: [],
    });
    expect(thruputNetworkInfo(id)).toBeUndefined();
  });
});
