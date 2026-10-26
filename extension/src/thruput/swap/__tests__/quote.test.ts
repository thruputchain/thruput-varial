import { quoteExactInput } from "../quote";
import {
  parseSwapDeployment,
  parseSwapCatalog,
  swapDeploymentKey,
} from "../deployment";
import { blocksSwap } from "../record";
import { SwapPhase } from "../types";
import { toBase58 } from "@thruputchain/client";

describe("Thruput swap quotes", () => {
  it("orders tokens by decoded bytes when base58 text order differs", () => {
    const first = toBase58(new Uint8Array(32).fill(14));
    const second = toBase58(new Uint8Array(32).fill(15));
    expect(first > second).toBe(true);
    const pool = {
      version: 1,
      network: "localnet",
      networkHash: "1".repeat(32),
      factory: first,
      router: first,
      handler: first,
      driver: first,
      tokens: [
        { address: first, symbol: "A", decimals: 6 },
        { address: second, symbol: "B", decimals: 6 },
      ],
    };
    expect(parseSwapDeployment(pool).tokens).toEqual(pool.tokens);
    expect(() =>
      parseSwapDeployment({ ...pool, tokens: [...pool.tokens].reverse() }),
    ).toThrow("ordered");
  });
  it("keeps deployment identity stable when browser storage reorders object keys", () => {
    const address = (value: string) =>
      toBase58(new Uint8Array(32).fill(parseInt(value.repeat(2), 16)));
    const original = parseSwapDeployment({
      version: 1,
      network: "localnet",
      networkHash: "1".repeat(32),
      factory: address("1"),
      router: address("2"),
      handler: address("3"),
      driver: address("4"),
      tokens: [
        { address: address("5"), symbol: "A", decimals: 6 },
        { address: address("6"), symbol: "B", decimals: 6 },
      ],
    });
    const reordered = parseSwapDeployment({
      tokens: original.tokens.map(({ address, symbol, decimals }) => ({
        decimals,
        symbol,
        address,
      })),
      driver: original.driver,
      handler: original.handler,
      router: original.router,
      factory: original.factory,
      networkHash: original.networkHash,
      network: original.network,
      version: original.version,
    });
    expect(swapDeploymentKey(reordered)).toBe(swapDeploymentKey(original));
    const second = {
      ...original,
      handler: address("a"),
      driver: address("b"),
      tokens: [
        original.tokens[0],
        { address: address("7"), symbol: "C", decimals: 6 },
      ],
    };
    expect(parseSwapCatalog(original)).toEqual([original]);
    expect(
      parseSwapCatalog({ version: 2, pools: [original, second] }),
    ).toHaveLength(2);
    expect(() =>
      parseSwapCatalog({ version: 2, pools: [original, reordered] }),
    ).toThrow("Duplicate swap pair");
    expect(() =>
      parseSwapCatalog({
        version: 2,
        pools: [
          original,
          {
            ...second,
            tokens: [{ ...original.tokens[0], decimals: 9 }, second.tokens[1]],
          },
        ],
      }),
    ).toThrow("Conflicting swap token metadata");
    const pending = {
      phase: SwapPhase.ENQUEUE_UNKNOWN,
      quote: { deployment: original },
    };
    expect(blocksSwap(pending, reordered)).toBe(true);
    expect(
      blocksSwap(pending, { ...original, networkHash: address("9") }),
    ).toBe(false);
    expect(
      blocksSwap(pending, {
        ...original,
        tokens: [
          { ...original.tokens[0], address: address("7") },
          { ...original.tokens[1], address: address("8") },
        ],
      }),
    ).toBe(false);
  });
  it("uses the pool fee and rounds minimum output down", () => {
    expect(quoteExactInput(1000000n, 1000000000n, 1000000000n, 50)).toEqual({
      amountOut: 996006n,
      minimumOut: 991025n,
      priceImpactBps: 39n,
    });
  });
  it("rejects zero output, excessive slippage, and overflowing arithmetic", () => {
    expect(() => quoteExactInput(1n, 1000000000n, 1n, 50)).toThrow();
    expect(() => quoteExactInput(100n, 1000n, 1000n, 501)).toThrow();
    expect(() => quoteExactInput(1n << 255n, 1000n, 1000n, 50)).toThrow();
  });
  it("does not accept hosted or malformed deployments as a local development override", () => {
    expect(() =>
      parseSwapDeployment({ version: 1, network: "futurenet", tokens: [] }),
    ).toThrow();
    expect(() => parseSwapDeployment(null)).toThrow();
  });
});
