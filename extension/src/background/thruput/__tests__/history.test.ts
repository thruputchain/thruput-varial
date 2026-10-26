import { loadThruputHistory, parseHistoryCursors } from "../history";
import { HOG_TOKEN } from "thruput/networks";
import { mergeThruputHistory } from "thruput/history";
import { ThruputHistoryKind } from "thruput/types";
import { sha256Hash, blockHeight } from "@thruputchain/protocol";
import { fromHex0x, toBase58 } from "@thruputchain/client";

const owner = "11111111111111111111111111111112";
const hash = sha256Hash(new Uint8Array(32).fill(1));
const fixture = () => ({
  getTransactionsByRootAddress: jest.fn(async () => ({
    transactions: [],
    nextCursor: "opaque-cursor",
    oldestIndexedBlockHeight: blockHeight(1n),
    latestIndexedBlockHeight: blockHeight(20n),
  })),
  getContractEvents: jest.fn(async (_query: unknown) => ({
    events: [
      {
        transactionHash: hash,
        blockHeight: blockHeight(5n),
        sequenceNumber: 1,
        fields: { amount: 10n },
      },
    ],
    nextCursor: null,
    oldestIndexedBlockHeight: blockHeight(1n),
    latestIndexedBlockHeight: blockHeight(20n),
  })),
});
type Client = Parameters<typeof loadThruputHistory>[0];

describe("Thruput history pagination", () => {
  it("round trips cursors for manual and discovered tokens beyond the old limit", async () => {
    const client = fixture();
    const tokens = Array.from({ length: 100 }, (_, index) => ({
      address: toBase58(new Uint8Array(32).fill(index + 1)),
      symbol: "T",
      decimals: 6,
    }));
    const page = await loadThruputHistory(
      client as unknown as Client,
      owner,
      tokens,
      { tokens: {} },
    );
    const cursors = parseHistoryCursors(page.cursors, tokens.length);
    expect(Object.keys(cursors.tokens)).toHaveLength(100);
    await loadThruputHistory(
      client as unknown as Client,
      owner,
      tokens,
      cursors,
    );
    expect(client.getContractEvents).toHaveBeenCalledTimes(100);
    expect(() => parseHistoryCursors(page.cursors, 99)).toThrow(
      "Invalid token cursors",
    );
  });
  it("keeps empty pages with a continuation cursor and includes incoming events", async () => {
    const client = fixture();
    const page = await loadThruputHistory(
      client as unknown as Client,
      owner,
      [HOG_TOKEN],
      { tokens: {} },
    );
    expect(page.hasMore).toBe(true);
    expect(page.cursors.transactions).toBe("opaque-cursor");
    expect(page.cursors.tokens[HOG_TOKEN.address]).toBeNull();
    expect(page.rows[0]).toMatchObject({
      kind: ThruputHistoryKind.RECEIVED,
      rawAmount: "10",
      height: "5",
    });
    // Native transfer topic from Futurenet rc.16 receipt
    // 4LqXYPKp3tvmBStGhxjWbvDBNShS2VejRe3hEVkeYUgC. The pre-rename
    // groundhog-erc20-if signature silently returns no incoming transfers.
    expect(client.getContractEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({
          signature: fromHex0x(
            "0x5229153abd7aabc422c9e2217845f087f3819787d3d72375155f4c65f2089cce",
          ),
        }),
      }),
    );
  });

  it("does not restart exhausted walks and retains failed sources' cursors", async () => {
    const client = fixture();
    client.getContractEvents.mockRejectedValueOnce(
      new Error("Indexer unavailable"),
    );
    const page = await loadThruputHistory(
      client as unknown as Client,
      owner,
      [HOG_TOKEN],
      { transactions: null, tokens: { [HOG_TOKEN.address]: "0xaa" } },
    );
    expect(client.getTransactionsByRootAddress).not.toHaveBeenCalled();
    expect(page.cursors.tokens[HOG_TOKEN.address]).toBe("0xaa");
    expect(page.unavailable).toEqual([HOG_TOKEN.address]);
    expect(page.hasMore).toBe(true);
  });

  it("deduplicates page boundaries and orders heights without floating-point conversion", () => {
    const row = {
      id: "event:a",
      kind: ThruputHistoryKind.RECEIVED,
      hash: owner,
      height: "9007199254740992",
    };
    const newer = { ...row, id: "event:b", height: "9007199254740993" };
    expect(
      mergeThruputHistory([row], [row, newer]).map((item) => item.id),
    ).toEqual(["event:b", "event:a"]);
  });

  it("rejects malformed cursor state before RPC", () => {
    expect(() =>
      parseHistoryCursors({ transactions: "", tokens: {} }),
    ).toThrow();
    expect(() =>
      parseHistoryCursors({ tokens: { "invalid-address": null } }),
    ).toThrow();
  });
});
