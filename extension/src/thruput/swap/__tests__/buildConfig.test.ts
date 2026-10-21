import fs from "fs";

jest.mock("fs", () => ({ readFileSync: jest.fn() }));
const load = require("../../../../webpack/thruput-swap-config");
const original = process.env.THRUPUT_LOCAL_SWAP_CONFIG;
afterEach(() => {
  if (original === undefined) delete process.env.THRUPUT_LOCAL_SWAP_CONFIG;
  else process.env.THRUPUT_LOCAL_SWAP_CONFIG = original;
  jest.clearAllMocks();
});
describe("local swap build opt-in", () => {
  it("loads a public multi-pool catalog without allowing arbitrary extra fields", () => {
    const address = "11111111111111111111111111111112";
    const pool = {
      version: 1,
      network: "localnet",
      networkHash: "1".repeat(32),
      factory: address,
      router: address,
      handler: address,
      driver: address,
      tokens: [
        { address, symbol: "A", decimals: 6 },
        {
          address: "11111111111111111111111111111113",
          symbol: "B",
          decimals: 6,
        },
      ],
    };
    const catalog = { version: 2, pools: [pool] };
    process.env.THRUPUT_LOCAL_SWAP_CONFIG = "/fixture.json";
    jest.mocked(fs.readFileSync).mockReturnValue(JSON.stringify(catalog));
    expect(load({})).toEqual(catalog);
    jest
      .mocked(fs.readFileSync)
      .mockReturnValue(
        JSON.stringify({ ...catalog, privateKey: "not-public-config" }),
      );
    expect(() => load({})).toThrow("Invalid public local swap deployment");
  });
  it("does not load a fixture by default", () => {
    delete process.env.THRUPUT_LOCAL_SWAP_CONFIG;
    expect(load({})).toBeNull();
    expect(fs.readFileSync).not.toHaveBeenCalled();
  });
  it.each([
    { PRODUCTION: true },
    { BUILD_TYPE: "production" },
    { BUILD_TYPE: "beta" },
  ])("ignores the local override in release builds: %p", (env) => {
    process.env.THRUPUT_LOCAL_SWAP_CONFIG = "/not-read.json";
    expect(load(env)).toBeNull();
    expect(fs.readFileSync).not.toHaveBeenCalled();
  });
  it("rejects non-deployment data before embedding a local file", () => {
    process.env.THRUPUT_LOCAL_SWAP_CONFIG = "/fixture.json";
    jest
      .mocked(fs.readFileSync)
      .mockReturnValue(JSON.stringify({ privateKey: "not-a-deployment" }));
    expect(() => load({})).toThrow("Invalid public local swap deployment");
  });
});
