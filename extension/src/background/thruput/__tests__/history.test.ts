import { createHash } from "node:crypto";
import { Keypair } from "stellar-sdk";
import {
  addressFromBase58,
  createPubkeyAccount,
  createTransaction,
  defaultWalletAdapter,
  Ed25519Signer,
  serializeTransaction,
} from "@thruputchain/client";
import { ERC20, tokenTransferEvent } from "@thruputchain/client/contracts";
import { gasAmount } from "@thruputchain/protocol";
import { thruputAccount } from "thruput/accounts";
import {
  describeThruputHistory,
  loadThruputHistory,
  parseHistoryCursors,
} from "../history";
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
  it("advances past a page with only malformed transfers", async () => {
    const client = fixture();
    client.getContractEvents.mockImplementationOnce(async (query) => {
      (query as { onDecodeError: () => void }).onDecodeError();
      return {
        events: [],
        nextCursor: "older",
        oldestIndexedBlockHeight: blockHeight(1n),
        latestIndexedBlockHeight: blockHeight(20n),
      } as never;
    });
    const page = await loadThruputHistory(
      client as unknown as Client,
      owner,
      [HOG_TOKEN],
      { transactions: null, tokens: {} },
    );
    expect(client.getContractEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "older" }),
    );
    expect(page).toMatchObject({
      skippedTransfers: true,
      unavailable: [],
      hasMore: false,
    });
    expect(page.rows).toHaveLength(1);
  });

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
      failed: false,
      rawAmount: "10",
      height: "5",
    });
    // Native transfer topic from Futurenet rc.16 receipt
    // 4LqXYPKp3tvmBStGhxjWbvDBNShS2VejRe3hEVkeYUgC. The pre-rename
    // groundhog-erc20-if signature silently returns no incoming transfers.
    expect(client.getContractEvents).toHaveBeenCalledWith(
      expect.objectContaining({ event: tokenTransferEvent }),
    );
    const filter = tokenTransferEvent.filter({
      addresses: [addressFromBase58(HOG_TOKEN.address)],
    });
    expect(filter.topics?.topic0).toEqual([
      fromHex0x(
        "0x5229153abd7aabc422c9e2217845f087f3819787d3d72375155f4c65f2089cce",
      ),
      fromHex0x(
        "0xa573b6e2ba82b03cbaa55f90736c34750bb227fd48e0380418fae66bb8830945",
      ),
    ]);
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

  it("reads more event pages in one request until it finds a transfer", async () => {
    const client = fixture();
    const empty = {
      events: [],
      nextCursor: "next",
      oldestIndexedBlockHeight: blockHeight(1n),
      latestIndexedBlockHeight: blockHeight(20n),
    };
    client.getContractEvents
      .mockResolvedValueOnce({ ...empty, nextCursor: "page-2" } as never)
      .mockResolvedValueOnce({ ...empty, nextCursor: "page-3" } as never);
    const page = await loadThruputHistory(
      client as unknown as Client,
      owner,
      [HOG_TOKEN],
      { transactions: null, tokens: {} },
    );
    expect(client.getContractEvents).toHaveBeenCalledTimes(3);
    expect(page.rows).toHaveLength(1);
    expect(page.cursors.tokens[HOG_TOKEN.address]).toBeNull();
  });

  it("returns a cursor after a few empty pages", async () => {
    const client = fixture();
    let next = 0;
    client.getContractEvents.mockImplementation(
      async () =>
        ({
          events: [],
          nextCursor: `page-${(next += 1)}`,
          oldestIndexedBlockHeight: blockHeight(1n),
          latestIndexedBlockHeight: blockHeight(20n),
        }) as never,
    );
    const page = await loadThruputHistory(
      client as unknown as Client,
      owner,
      [HOG_TOKEN],
      { transactions: null, tokens: {} },
    );
    expect(client.getContractEvents).toHaveBeenCalledTimes(8);
    expect(page.cursors.tokens[HOG_TOKEN.address]).toBe("page-8");
    expect(page.hasMore).toBe(true);
  });
});

describe("Thruput history descriptions", () => {
  const seed = new Uint8Array(32).fill(8);
  const signer = createPubkeyAccount({ signer: new Ed25519Signer(seed) });
  const account = thruputAccount(
    Keypair.fromRawEd25519Seed(Buffer.from(seed)).publicKey(),
    "Account 1",
  );
  const recipient = new Uint8Array(32).fill(3);
  const transfer = createTransaction({
    invocation: defaultWalletAdapter.createRootInvocation(signer.address, {
      gasLimit: gasAmount(1_000_000n),
      invocation: ERC20.v0_1.transfer.invocation(
        addressFromBase58(HOG_TOKEN.address),
        gasAmount(500_000n),
        { receiver: recipient as never, amount: 25n },
      ),
    }),
    uniquifier: { nonce: 1n, block_expiry_height: blockHeight(100n) },
    auth_claim: signer.authClaim,
    contracts_to_deploy: [],
  });
  const xdr = serializeTransaction(transfer);
  const transferHash = new Uint8Array(
    createHash("sha256").update(xdr).digest(),
  );

  const client = (result: "return" | "abort") => ({
    requireMethods: jest.fn(),
    getBlockByHeight: jest.fn(async () => ({
      blockTimepoint: 1_796_000_000_123_456_789n,
    })),
    getTransactionInput: jest.fn(async () => ({
      status: "available",
      transactionHash: transferHash,
      blockHeight: 7n,
      transactionXdr: xdr,
    })),
    getTransactionReceipt: jest.fn(async () => ({
      execution:
        result === "return"
          ? { result, returnData: new Uint8Array() }
          : { result, abortData: new Uint8Array() },
    })),
  });
  const row = {
    id: "tx:1",
    kind: ThruputHistoryKind.TRANSACTION,
    hash: toBase58(transferHash),
    height: "7",
  };

  it("adds the block time and describes a transfer from this account", async () => {
    const [described] = await describeThruputHistory(
      client("return") as unknown as Client,
      account,
      [HOG_TOKEN],
      "network-a",
      [row],
    );
    expect(described).toMatchObject({
      kind: ThruputHistoryKind.SENT,
      time: 1_796_000_000_123,
      token: HOG_TOKEN,
      rawAmount: "25",
      counterparty: toBase58(recipient),
      failed: false,
    });
  });

  it("marks a transaction whose execution aborted", async () => {
    const [described] = await describeThruputHistory(
      client("abort") as unknown as Client,
      account,
      [HOG_TOKEN],
      "network-b",
      [row],
    );
    expect(described).toMatchObject({ failed: true });
  });

  it("reads each block once for rows in the same block", async () => {
    const node = client("return");
    await describeThruputHistory(
      node as unknown as Client,
      account,
      [HOG_TOKEN],
      "network-d",
      [row, { ...row, id: "tx:2" }, { ...row, id: "tx:3" }],
    );
    expect(node.getBlockByHeight).toHaveBeenCalledTimes(1);
  });

  it("keeps the row when the node cannot describe it", async () => {
    const failing = client("return");
    failing.getBlockByHeight.mockRejectedValue(new Error("Disconnected"));
    failing.getTransactionInput.mockRejectedValue(new Error("Disconnected"));
    const [described] = await describeThruputHistory(
      failing as unknown as Client,
      account,
      [HOG_TOKEN],
      "network-c",
      [row],
    );
    expect(described).toEqual(row);
  });
});
