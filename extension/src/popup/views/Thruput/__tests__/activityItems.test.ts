import { HOG_TOKEN, ThruputNetwork } from "thruput/networks";
import {
  ThruputHistoryKind,
  ThruputOutcome,
  type ThruputHistoryRow,
  type ThruputOutgoing,
} from "thruput/types";

import {
  buildActivityItems,
  groupActivityByMonth,
  ThruputActivityStatus,
} from "../activityItems";

const networkHash = "network";
const record = (
  hash: string,
  outcome: ThruputOutcome,
  createdAt: number,
): ThruputOutgoing => ({
  hash,
  networkHash,
  network: ThruputNetwork.FUTURENET,
  signedTransaction: "0x00",
  account: "account",
  createdAt,
  outcome,
});
const row = (
  id: string,
  hash: string,
  kind: ThruputHistoryKind,
  time?: number,
): ThruputHistoryRow => ({ id, hash, kind, height: "1", time });

describe("Thruput activity items", () => {
  it("shows a sent transaction once, with the record this wallet saved", () => {
    const items = buildActivityItems(
      [row("tx:a", "a", ThruputHistoryKind.SENT, 2000)],
      [record("a", ThruputOutcome.CONFIRMED, 1000)],
      networkHash,
    );
    expect(items).toHaveLength(1);
    expect(items[0].record?.hash).toBe("a");
  });

  it("shows a record that the history has not found yet, newest first", () => {
    const items = buildActivityItems(
      [
        {
          ...row("event:b", "b", ThruputHistoryKind.RECEIVED, 1000),
          token: HOG_TOKEN,
          rawAmount: "1",
        },
      ],
      [record("c", ThruputOutcome.SUBMITTED, 3000)],
      networkHash,
    );
    expect(items.map((item) => item.hash)).toEqual(["c", "b"]);
    expect(items[0].record?.outcome).toBe(ThruputOutcome.SUBMITTED);
  });

  it("does not join a received transfer to a record with the same hash", () => {
    const items = buildActivityItems(
      [row("event:a", "a", ThruputHistoryKind.RECEIVED, 2000)],
      [record("a", ThruputOutcome.CONFIRMED, 1000)],
      networkHash,
    );
    expect(items).toHaveLength(2);
    expect(items.find((item) => item.id === "event:a")?.record).toBeUndefined();
  });

  it("shows success only with evidence, and keeps an unknown outcome", () => {
    const items = buildActivityItems(
      [
        {
          ...row("tx:a", "a", ThruputHistoryKind.TRANSACTION, 5),
          failed: true,
        },
        row("tx:b", "b", ThruputHistoryKind.TRANSACTION, 4),
        { ...row("tx:c", "c", ThruputHistoryKind.SENT, 3), failed: false },
        row("tx:d", "d", ThruputHistoryKind.TRANSACTION, 2),
        row("tx:e", "e", ThruputHistoryKind.TRANSACTION, 1),
        row("tx:f", "f", ThruputHistoryKind.TRANSACTION, 0),
      ],
      [
        record("b", ThruputOutcome.FAILED, 1),
        record("d", ThruputOutcome.CONFIRMED, 1),
        record("e", ThruputOutcome.SUBMITTED, 1),
      ],
      networkHash,
    );
    expect(items.map((item) => item.status)).toEqual([
      ThruputActivityStatus.FAILED,
      ThruputActivityStatus.FAILED,
      ThruputActivityStatus.SUCCEEDED,
      ThruputActivityStatus.SUCCEEDED,
      ThruputActivityStatus.PENDING,
      ThruputActivityStatus.UNKNOWN,
    ]);
  });

  it("prefers a receipt the history read over a record not checked yet", () => {
    const items = buildActivityItems(
      [
        { ...row("tx:a", "a", ThruputHistoryKind.SENT, 2), failed: true },
        { ...row("tx:b", "b", ThruputHistoryKind.SENT, 1), failed: false },
      ],
      [
        record("a", ThruputOutcome.SUBMITTED, 1),
        record("b", ThruputOutcome.UNKNOWN, 1),
      ],
      networkHash,
    );
    expect(items.map((item) => item.status)).toEqual([
      ThruputActivityStatus.FAILED,
      ThruputActivityStatus.SUCCEEDED,
    ]);
    // The records stay attached, so their recovery actions remain.
    expect(items.every((item) => item.record)).toBe(true);
  });

  it("groups items by month and puts items with no time first", () => {
    const sections = groupActivityByMonth(
      buildActivityItems(
        [
          row("1", "1", ThruputHistoryKind.TRANSACTION, Date.UTC(2026, 11, 15)),
          row("2", "2", ThruputHistoryKind.TRANSACTION, Date.UTC(2026, 10, 15)),
          row("3", "3", ThruputHistoryKind.TRANSACTION),
        ],
        [],
        networkHash,
      ),
    );
    expect(sections.map((section) => section.items.length)).toEqual([1, 1, 1]);
    expect(sections[0].monthYear).toBe("");
  });
});
