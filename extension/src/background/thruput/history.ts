import {
  addressFromBase58,
  hashFromBase58,
  readTransactionInput,
  serializeTransaction,
  toBase58,
  toHex0x,
} from "@thruputchain/client";
import {
  thruput_erc20_if,
  thruput_token_if,
} from "@thruputchain/client/contracts";
import {
  WalletProviderError,
  parseWalletIdentifier,
} from "@thruputchain/client/provider";
import type { ThruputAccount } from "thruput/accounts";
import type { ThruputToken } from "thruput/networks";
import { inspectThruputTransaction } from "thruput/transactions";
import {
  ThruputHistoryKind,
  type ThruputHistoryPage,
  type ThruputHistoryCursors,
  type ThruputHistoryRow,
} from "thruput/types";
import type { connectThruput } from "./network";

type Client = Awaited<ReturnType<typeof connectThruput>>;

/**
 * The node scans token events in order and does not index the recipient, so
 * a page can be empty while older transfers exist. One request reads up to
 * this many pages for each token before it returns a cursor.
 */
const TOKEN_PAGES_PER_REQUEST = 8;

const cursor = (value: unknown): string | null | undefined => {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string" || value.length > 32770 || value.length === 0)
    throw new WalletProviderError(-32602, "Invalid history cursor");
  return value;
};

export const parseHistoryCursors = (
  value: unknown,
  tokenLimit = 65,
): ThruputHistoryCursors => {
  if (value === undefined) return { tokens: {} };
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new WalletProviderError(-32602, "Invalid history cursors");
  const raw = value as Record<string, unknown>;
  if (
    !raw.tokens ||
    typeof raw.tokens !== "object" ||
    Array.isArray(raw.tokens) ||
    Object.keys(raw.tokens).length > tokenLimit
  )
    throw new WalletProviderError(-32602, "Invalid token cursors");
  return {
    transactions: cursor(raw.transactions),
    tokens: Object.fromEntries(
      Object.entries(raw.tokens).map(([key, next]) => [
        parseWalletIdentifier(key),
        cursor(next),
      ]),
    ),
  };
};

const erc20 = thruput_erc20_if.v0_1.events.TransferEvent;
const tokenTransfer = thruput_token_if.v0_1.events.TransferEvent;
const receivedTransfer: typeof erc20 = {
  ...erc20,
  filter(input) {
    const filter = erc20.filter(input);
    return {
      ...filter,
      topics: {
        ...filter.topics,
        topic0: [erc20.signature, tokenTransfer.signature],
      },
    };
  },
  decode(event) {
    const decoded = erc20.decode(event) ?? tokenTransfer.decode(event);
    return decoded && decoded.fields.amount >= 0n ? decoded : null;
  },
};

/** Newest transfers of `token` to `owner`, or the page after `cursor`. */
const readTransfersTo = (
  client: Client,
  token: string,
  owner: string,
  cursor: string | undefined,
) =>
  client.getContractEvents({
    event: receivedTransfer,
    addresses: [addressFromBase58(token)],
    topics: { to: addressFromBase58(owner) },
    limit: 20,
    ...(cursor
      ? { cursor }
      : { start: { anchor: { kind: "atEnd" }, order: "descending" } }),
  });

export const loadThruputHistory = async (
  client: Client,
  owner: string,
  tokens: ThruputToken[],
  input: ThruputHistoryCursors,
): Promise<ThruputHistoryPage> => {
  const result: ThruputHistoryPage = {
    rows: [],
    cursors: {
      transactions: input.transactions,
      tokens: Object.fromEntries(
        tokens.map((token) => [token.address, input.tokens[token.address]]),
      ),
    },
    coverage: [],
    unavailable: [],
    hasMore: false,
  };
  await Promise.all([
    (async () => {
      if (input.transactions === null) return;
      try {
        const page = await client.getTransactionsByRootAddress({
          address: addressFromBase58(owner),
          limit: 20,
          ...(input.transactions
            ? { cursor: input.transactions }
            : { start: { anchor: { kind: "atEnd" }, order: "descending" } }),
        });
        if (input.transactions && page.nextCursor === input.transactions)
          throw new Error("History cursor did not advance");
        result.rows.push(
          ...page.transactions.map((record) => ({
            id: `tx:${toBase58(record.transactionHash)}`,
            kind: ThruputHistoryKind.TRANSACTION,
            hash: toBase58(record.transactionHash),
            height: record.blockHeight.toString(),
          })),
        );
        result.cursors.transactions = page.nextCursor;
        result.coverage.push({
          source: "account",
          oldestBlock: page.oldestIndexedBlockHeight.toString(),
          latestBlock: page.latestIndexedBlockHeight.toString(),
        });
      } catch {
        result.unavailable.push("account");
      }
    })(),
    ...tokens.map(async (token) => {
      let previous = input.tokens[token.address];
      if (previous === null) return;
      try {
        for (let pages = 0; pages < TOKEN_PAGES_PER_REQUEST; pages++) {
          const page = await readTransfersTo(
            client,
            token.address,
            owner,
            previous,
          );
          if (previous && page.nextCursor === previous)
            throw new Error("Event cursor did not advance");
          result.rows.push(
            ...page.events.map((entry) => ({
              id: `event:${token.address}:${toBase58(entry.transactionHash)}:${entry.sequenceNumber}`,
              kind: ThruputHistoryKind.RECEIVED,
              // Only a successful execution emits its events.
              failed: false,
              hash: toBase58(entry.transactionHash),
              height: entry.blockHeight.toString(),
              token,
              rawAmount: entry.fields.amount.toString(),
              ...(entry.topics?.from
                ? { counterparty: toBase58(entry.topics.from) }
                : {}),
            })),
          );
          result.cursors.tokens[token.address] = page.nextCursor;
          if (pages === 0)
            result.coverage.push({
              source: token.address,
              oldestBlock: page.oldestIndexedBlockHeight.toString(),
              latestBlock: page.latestIndexedBlockHeight.toString(),
            });
          if (page.events.length || page.nextCursor === null) break;
          previous = page.nextCursor;
        }
      } catch {
        result.unavailable.push(token.address);
      }
    }),
  ]);
  result.hasMore =
    result.unavailable.length > 0 ||
    result.cursors.transactions !== null ||
    tokens.some((token) => result.cursors.tokens[token.address] !== null);
  return result;
};

const MAX_CACHED_BLOCK_TIMES = 4096;
/**
 * Block times do not change, so they are kept for the life of the worker.
 * The cache holds the request, so rows in one block share one read.
 */
const blockTimes = new Map<string, Promise<number | undefined>>();

const blockTime = (
  client: Client,
  networkHash: string,
  height: string,
): Promise<number | undefined> => {
  const key = `${networkHash}:${height}`;
  const cached = blockTimes.get(key);
  if (cached) return cached;
  if (blockTimes.size >= MAX_CACHED_BLOCK_TIMES) blockTimes.clear();
  const time = client
    .getBlockByHeight({ blockHeight: BigInt(height) })
    // The node reports nanoseconds since 1970.
    .then((block) =>
      block ? Number(block.blockTimepoint / 1_000_000n) : undefined,
    );
  blockTimes.set(key, time);
  // A failed or empty read is tried again next time.
  time.then(
    (value) => {
      if (value === undefined) blockTimes.delete(key);
    },
    () => blockTimes.delete(key),
  );
  return time;
};

/**
 * What a transaction from this account did. A single token transfer becomes
 * a sent row. Anything else stays a generic transaction. The decoder is the
 * one the approval screen uses.
 */
const describeTransaction = async (
  client: Client,
  account: ThruputAccount,
  tokens: ThruputToken[],
  row: ThruputHistoryRow,
): Promise<ThruputHistoryRow> => {
  const transactionHash = hashFromBase58(row.hash);
  const [input, receipt] = await Promise.all([
    readTransactionInput(client, { transactionHash }),
    client.getTransactionReceipt({ transactionHash }),
  ]);
  const described: ThruputHistoryRow = { ...row };
  if (receipt && "result" in receipt.execution)
    described.failed = receipt.execution.result !== "return";
  if (!("status" in input) || input.status !== "available") return described;
  try {
    const { review } = inspectThruputTransaction(
      toHex0x(serializeTransaction(input.transaction)),
      account,
    );
    const [call] = review.calls;
    const token = tokens.find((item) => item.address === call?.target);
    if (
      review.method === "execute" &&
      review.calls.length === 1 &&
      !review.grants.length &&
      !call.tokens.length &&
      call.transfer &&
      token
    )
      return {
        ...described,
        kind: ThruputHistoryKind.SENT,
        token,
        rawAmount: call.transfer.rawAmount,
        counterparty: call.transfer.recipient,
      };
  } catch {
    // Not a transaction this wallet can describe. Show it as a transaction.
  }
  return described;
};

/**
 * Adds block times, and describes transactions from this account. A row
 * that cannot be described keeps what the history page already had.
 */
export const describeThruputHistory = async (
  client: Client,
  account: ThruputAccount,
  tokens: ThruputToken[],
  networkHash: string,
  rows: ThruputHistoryRow[],
): Promise<ThruputHistoryRow[]> =>
  Promise.all(
    rows.map(async (row) => {
      const [time, described] = await Promise.all([
        blockTime(client, networkHash, row.height).catch(() => undefined),
        row.kind === ThruputHistoryKind.TRANSACTION
          ? describeTransaction(client, account, tokens, row).catch(() => row)
          : row,
      ]);
      return time === undefined ? described : { ...described, time };
    }),
  );
