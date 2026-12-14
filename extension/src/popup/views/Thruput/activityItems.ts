import type { ThruputToken } from "thruput/networks";
import {
  ThruputHistoryKind,
  ThruputOutcome,
  type ThruputHistoryRow,
  type ThruputOutgoing,
} from "thruput/types";

export enum ThruputActivityStatus {
  SUCCEEDED = "succeeded",
  FAILED = "failed",
  /** Submitted by this wallet and not resolved yet. */
  PENDING = "pending",
  /** The node did not report the outcome. */
  UNKNOWN = "unknown",
}

/** One row of the Thruput Activity list. */
export interface ThruputActivityItem {
  id: string;
  hash: string;
  kind: ThruputHistoryKind;
  /** Milliseconds since 1970: the block time, or when this wallet sent it. */
  time?: number;
  height?: string;
  token?: ThruputToken;
  /** A saved send that the history has not found yet. Its token is not known. */
  isUnindexed?: boolean;
  rawAmount?: string;
  counterparty?: string;
  /** Success needs evidence: a receipt, a resolved record or an event. */
  status: ThruputActivityStatus;
  /** The submission this wallet saved, when it sent the transaction. */
  record?: ThruputOutgoing;
}

export interface ThruputActivitySection {
  /** "month:year", as Varial's Activity uses, or "" when the time is unknown. */
  monthYear: string;
  items: ThruputActivityItem[];
}

export const isUnresolved = (record?: ThruputOutgoing) =>
  record?.outcome === ThruputOutcome.UNKNOWN ||
  record?.outcome === ThruputOutcome.SUBMITTED;

/**
 * A receipt that the history read is the strongest evidence, also when the
 * saved record is not checked yet. Recovery actions depend on the record
 * alone, not on this status.
 */
const statusOf = (failed?: boolean, record?: ThruputOutgoing) => {
  if (failed === true) return ThruputActivityStatus.FAILED;
  if (failed === false) return ThruputActivityStatus.SUCCEEDED;
  if (isUnresolved(record)) return ThruputActivityStatus.PENDING;
  if (record?.outcome === ThruputOutcome.FAILED)
    return ThruputActivityStatus.FAILED;
  if (record?.outcome === ThruputOutcome.CONFIRMED)
    return ThruputActivityStatus.SUCCEEDED;
  return ThruputActivityStatus.UNKNOWN;
};

const recordKey = (record: ThruputOutgoing) =>
  `${record.networkHash}:${record.hash}`;

/**
 * Joins the history pages with the transactions this wallet sent. A sent
 * transaction that the history has found shows once, with its saved record.
 * A saved record that the history has not found yet shows on its own, so an
 * unresolved transfer is never hidden. Newest first.
 */
export const buildActivityItems = (
  rows: ThruputHistoryRow[],
  records: ThruputOutgoing[],
  networkHash: string,
): ThruputActivityItem[] => {
  const recordFor = new Map(
    records
      .filter((record) => record.networkHash === networkHash)
      .map((record) => [record.hash, record]),
  );
  const items: ThruputActivityItem[] = rows.map((row) => {
    const record =
      row.kind === ThruputHistoryKind.RECEIVED
        ? undefined
        : recordFor.get(row.hash);
    return {
      id: row.id,
      hash: row.hash,
      kind: row.kind,
      time: row.time,
      height: row.height,
      token: row.token,
      rawAmount: row.rawAmount,
      counterparty: row.counterparty,
      status: statusOf(row.failed, record),
      record,
    };
  });
  const found = new Set(
    rows
      .filter((row) => row.kind !== ThruputHistoryKind.RECEIVED)
      .map((row) => row.hash),
  );
  for (const record of records) {
    if (record.networkHash === networkHash && found.has(record.hash)) continue;
    items.push({
      id: `record:${recordKey(record)}`,
      hash: record.hash,
      kind: ThruputHistoryKind.TRANSACTION,
      time: record.createdAt,
      height: record.blockHeight,
      status: statusOf(undefined, record),
      record,
      isUnindexed: true,
    });
  }
  return items.sort((a, b) => (b.time ?? Infinity) - (a.time ?? Infinity));
};

/** Groups items by month, as Varial's Activity does. */
export const groupActivityByMonth = (
  items: ThruputActivityItem[],
): ThruputActivitySection[] =>
  items.reduce<ThruputActivitySection[]>((sections, item) => {
    const date = item.time === undefined ? undefined : new Date(item.time);
    const monthYear = date ? `${date.getMonth()}:${date.getFullYear()}` : "";
    const last = sections[sections.length - 1];
    if (last?.monthYear === monthYear) last.items.push(item);
    else sections.push({ monthYear, items: [item] });
    return sections;
  }, []);

/** "Dec 01", as Varial's Activity rows show dates. */
export const shortDate = (time: number) =>
  new Date(time).toDateString().split(" ").slice(1, 3).join(" ");
