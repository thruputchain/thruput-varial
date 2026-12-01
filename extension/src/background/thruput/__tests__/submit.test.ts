import { ThruputNetwork } from "thruput/networks";
import { ThruputOutcome, type ThruputOutgoing } from "thruput/types";

import { pruneResolvedRecords } from "../submit";

const record = (index: number, outcome: ThruputOutcome): ThruputOutgoing => ({
  hash: `hash-${index}`,
  networkHash: "network",
  network: ThruputNetwork.FUTURENET,
  signedTransaction: "0x00",
  account: "account",
  createdAt: index,
  outcome,
});

describe("pruneResolvedRecords", () => {
  it("keeps every record while there is room", () => {
    const records = [record(1, ThruputOutcome.CONFIRMED)];
    expect(pruneResolvedRecords(records)).toBe(records);
  });

  it("removes the oldest resolved records to make room for one more", () => {
    const records = [
      record(0, ThruputOutcome.UNKNOWN),
      ...Array.from({ length: 127 }, (_, index) =>
        record(index + 1, ThruputOutcome.CONFIRMED),
      ),
    ];
    const pruned = pruneResolvedRecords(records);
    expect(pruned).toHaveLength(127);
    expect(pruned.map((item) => item.hash)).not.toContain("hash-1");
    expect(pruned[0].hash).toBe("hash-0");
  });

  it("never removes an unresolved record", () => {
    const records = Array.from({ length: 128 }, (_, index) =>
      record(
        index,
        index % 2 ? ThruputOutcome.SUBMITTED : ThruputOutcome.UNKNOWN,
      ),
    );
    expect(pruneResolvedRecords(records)).toHaveLength(128);
  });
});
