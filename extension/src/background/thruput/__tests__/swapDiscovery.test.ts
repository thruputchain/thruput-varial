import {
  addressFromBase58,
  toBase58,
  type CoreThruputClient,
} from "@thruputchain/client";
import { blockHeight, gasAmount } from "@thruputchain/protocol";
import { ThruputNetwork } from "thruput/networks";
import {
  FUTURENET_SWAP_FACTORY,
  parseSwapDeployment,
} from "thruput/swap/deployment";
import { SwapFactory } from "thruput/swap/generated/swap-factory";
import { discoverSwapPools, SwapDiscovery } from "../swapDiscovery";

const address = (n: number) =>
  addressFromBase58(toBase58(new Uint8Array(32).fill(n)));
const view = <T>(value: T) => ({
  value,
  stateBlockHeight: blockHeight(10n),
  gasUsed: gasAmount(1n),
  events: [],
});
const outcome = <T>(value: T) => ({ kind: "return" as const, ...view(value) });
const fixture = (count = 1n) => {
  jest
    .spyOn(SwapFactory.v0_1.allPairsLength, "view")
    .mockResolvedValue(view(count));
  jest
    .spyOn(SwapFactory.v0_1.pairAt, "view")
    .mockImplementation(async ({ args }) =>
      view([address(10 + Number(args.index)), address(20)] as const),
    );
  const client = {
    getStorage: jest.fn(async ({ address: contract }) => ({
      item: {
        kind: "bytestring",
        bytes: addressFromBase58(
          toBase58(contract) === FUTURENET_SWAP_FACTORY.factory
            ? FUTURENET_SWAP_FACTORY.router
            : FUTURENET_SWAP_FACTORY.factory,
        ),
      },
    })),
    readViews: jest.fn(async () => ({
      stateBlockHeight: blockHeight(11n),
      results: [
        outcome(address(30)),
        outcome({
          handler: address(30),
          driver: address(31),
          liquidity_token: address(32),
        }),
        outcome("A"),
        outcome<bigint | null>(6n),
        outcome("B"),
        outcome<bigint | null>(6n),
      ],
    })),
  };
  return {
    client,
    read: () =>
      discoverSwapPools(
        client as unknown as CoreThruputClient,
        FUTURENET_SWAP_FACTORY,
      ),
  };
};

afterEach(() => {
  jest.restoreAllMocks();
});

describe("on-chain swap discovery", () => {
  it.each([3, 5])(
    "rejects missing decimals at result %i instead of treating them as zero",
    async (missing) => {
      const f = fixture();
      const valid = await f.client.readViews();
      f.client.readViews.mockResolvedValue({
        ...valid,
        results: valid.results.map((result, index) =>
          index === missing ? outcome(null) : result,
        ),
      });
      await expect(f.read()).rejects.toThrow("Invalid swap token");
    },
  );
  it("enumerates pairs and derives deployments and token metadata from the factory", async () => {
    const f = fixture(2n);
    const pools = await f.read();
    expect(pools).toHaveLength(2);
    expect(pools[0]).toEqual({
      version: 1,
      ...FUTURENET_SWAP_FACTORY,
      handler: toBase58(address(30)),
      driver: toBase58(address(31)),
      tokens: [
        { address: toBase58(address(10)), symbol: "A", decimals: 6 },
        { address: toBase58(address(20)), symbol: "B", decimals: 6 },
      ],
    });
    expect(pools[1].tokens[0].address).toBe(toBase58(address(11)));
    expect(SwapFactory.v0_1.pairAt.view).toHaveBeenCalledWith(
      expect.objectContaining({
        args: { index: 1n },
        minStateBlockHeight: 10n,
      }),
    );
    expect(f.client.readViews).toHaveBeenCalledWith(
      expect.objectContaining({ minStateBlockHeight: 10n }),
    );
    expect(parseSwapDeployment(pools[0])).toEqual(pools[0]);
  });

  it("does not invent a configured pool when the factory is empty", async () => {
    const f = fixture(0n);
    await expect(f.read()).resolves.toEqual([]);
    expect(f.client.readViews).not.toHaveBeenCalled();
  });

  it("rejects a changed factory/router relationship before enumeration", async () => {
    const f = fixture();
    f.client.getStorage.mockResolvedValue({
      item: { kind: "bytestring", bytes: address(99) },
    });
    await expect(f.read()).rejects.toThrow("deployment changed");
    expect(SwapFactory.v0_1.allPairsLength.view).not.toHaveBeenCalled();
  });

  it("bounds factory scans instead of silently truncating the pool list", async () => {
    const f = fixture(129n);
    await expect(f.read()).rejects.toThrow("pool limit");
    expect(SwapFactory.v0_1.pairAt.view).not.toHaveBeenCalled();
  });

  it("rejects duplicate pairs, invalid token metadata, and inconsistent pool addresses", async () => {
    const f = fixture(2n);
    jest
      .mocked(SwapFactory.v0_1.pairAt.view)
      .mockResolvedValue(view([address(10), address(20)] as const));
    await expect(f.read()).rejects.toThrow("Duplicate swap pair");
    jest
      .mocked(SwapFactory.v0_1.allPairsLength.view)
      .mockResolvedValue(view(1n));
    const valid = await f.client.readViews();
    f.client.readViews.mockResolvedValue({
      ...valid,
      results: valid.results.map((value, index) =>
        index === 3 ? outcome(99n) : value,
      ),
    });
    await expect(f.read()).rejects.toThrow("Invalid swap token");
    f.client.readViews.mockResolvedValue({
      ...valid,
      results: valid.results.map((value, index) =>
        index === 0 ? outcome(address(99)) : value,
      ),
    });
    await expect(f.read()).rejects.toThrow("does not match");
  });

  it("coalesces requests, refreshes new pools after 30 seconds, and never serves expired data after failure", async () => {
    const pools = await fixture().read();
    const now = jest.spyOn(Date, "now").mockReturnValue(0);
    const connect = jest.fn(
      async () =>
        ({}) as Awaited<ReturnType<typeof import("../network").connectThruput>>,
    );
    const discover = jest.fn(
      async () => [] as Awaited<ReturnType<typeof discoverSwapPools>>,
    );
    const discovery = new SwapDiscovery(connect, discover);
    await Promise.all([
      discovery.deployments(FUTURENET_SWAP_FACTORY),
      discovery.deployments(FUTURENET_SWAP_FACTORY),
    ]);
    expect(connect).toHaveBeenCalledTimes(1);
    await discovery.deployments(FUTURENET_SWAP_FACTORY);
    expect(discover).toHaveBeenCalledTimes(1);
    discover.mockResolvedValue(pools);
    now.mockReturnValue(30_001);
    const refreshed = await discovery.deployments(FUTURENET_SWAP_FACTORY);
    expect(refreshed).toEqual(pools);
    refreshed[0].tokens[0].symbol = "Changed by caller";
    expect(await discovery.deployments(FUTURENET_SWAP_FACTORY)).toEqual(pools);
    now.mockReturnValue(60_002);
    discover.mockRejectedValueOnce(new Error("RPC unavailable"));
    await expect(
      discovery.deployments(FUTURENET_SWAP_FACTORY),
    ).rejects.toThrow();
    await discovery.deployments(FUTURENET_SWAP_FACTORY);
    expect(discover).toHaveBeenCalledTimes(4);
    await expect(
      discovery.deployments({
        network: ThruputNetwork.FUTURENET,
        networkHash: "1".repeat(32),
      }),
    ).rejects.toThrow("identity");
    expect(connect).toHaveBeenCalledTimes(4);
    await expect(
      discovery.deployments({
        network: ThruputNetwork.LOCALNET,
        networkHash: "1".repeat(32),
      }),
    ).resolves.toEqual([]);
    expect(connect).toHaveBeenCalledTimes(4);
  });
});
