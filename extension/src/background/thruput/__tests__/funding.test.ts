import {
  ThruputError,
  toBase58,
  UnsupportedRpcValue,
  type ThruputClient,
  type TransactionReceipt,
} from "@thruputchain/client";
import { fundThruputAccount } from "../funding";
import { ThruputStore, defaultThruputStorage } from "../storage";

const network = "1".repeat(32);
const hash = new Uint8Array(32).fill(1);
const fixture = () => {
  let disk = defaultThruputStorage();
  const write = jest.fn(async (next) => {
    disk = structuredClone(next);
  });
  const store = () => new ThruputStore({ read: async () => disk, write });
  const client = {
    requireMethods: jest.fn(),
    requestAirdropAttempt: jest.fn(async () => ({
      attemptStatus: "pending",
      transactionHash: hash,
    })),
    waitForTransactionReceipt: jest.fn(
      async (): Promise<TransactionReceipt> => ({
        transactionHash: hash,
        blockHeight: 2n,
        events: [],
        gasUsed: 1n,
        execution: { result: "return", returnData: new Uint8Array() },
      }),
    ),
  };
  const fund = () =>
    fundThruputAccount(
      store(),
      client as unknown as ThruputClient,
      network,
      network,
    );
  return { fund, client, write, disk: () => disk };
};

describe("native funding recovery", () => {
  it("finishes a known failed attempt and permits a new user request", async () => {
    const f = fixture();
    f.client.waitForTransactionReceipt.mockResolvedValueOnce({
      transactionHash: hash,
      blockHeight: 2n,
      events: [],
      gasUsed: 1n,
      execution: { result: "fault" },
    });
    await expect(f.fund()).rejects.toThrow(
      "Funding committed but execution failed",
    );
    expect(f.disk().airdrops).toEqual({});
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(1);
    await expect(f.fund()).resolves.toEqual({ hash: toBase58(hash) });
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(2);
    expect(f.client.requestAirdropAttempt.mock.calls[0]).not.toEqual(
      f.client.requestAirdropAttempt.mock.calls[1],
    );
  });
  it("resumes observation after restart without repeating the faucet request", async () => {
    const f = fixture();
    f.client.waitForTransactionReceipt.mockRejectedValueOnce(
      new Error("Disconnected"),
    );
    await expect(f.fund()).rejects.toThrow("Disconnected");
    expect(Object.values(f.disk().airdrops)[0].hash).toBe(toBase58(hash));
    await expect(f.fund()).resolves.toEqual({ hash: toBase58(hash) });
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(1);
    expect(f.disk().airdrops).toEqual({});
  });

  it("retains an ambiguous request with no hash and never repeats it", async () => {
    const f = fixture();
    f.client.requestAirdropAttempt.mockRejectedValueOnce(
      new Error("Disconnected"),
    );
    await expect(f.fund()).rejects.toThrow("Disconnected");
    await expect(f.fund()).rejects.toThrow("will not be repeated");
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(1);
    expect(Object.values(f.disk().airdrops)).toHaveLength(1);
  });

  it("preserves a committed but unfamiliar execution result", async () => {
    const f = fixture();
    f.client.waitForTransactionReceipt.mockResolvedValue({
      transactionHash: hash,
      blockHeight: 3n,
      events: [],
      gasUsed: 1n,
      execution: new UnsupportedRpcValue({ result: "future" }),
    });
    await expect(f.fund()).rejects.toThrow("execution is unknown");
    const saved = Object.values(f.disk().airdrops)[0];
    expect(saved.blockHeight).toBe("3");
    expect(saved.response).toContain("future");
    await expect(f.fund()).rejects.toThrow("execution is unknown");
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(1);
  });

  it("keeps the hash, height and raw error when the faucet stops, without asking again", async () => {
    const f = fixture();
    const raw = { code: -32014, message: "Funding stopped", data: {} };
    f.client.requestAirdropAttempt.mockRejectedValueOnce(
      new ThruputError("nativeRpcError", "Funding stopped", {
        context: {
          code: -32014,
          rpcMessage: "Funding stopped",
          method: "faucet_requestAirdrop",
          raw,
          kind: "fundingAttemptStopped",
          data: {
            kind: "fundingAttemptStopped",
            transactionHash: hash,
            receipt: {
              transactionHash: hash,
              blockHeight: 4n,
              events: [],
              gasUsed: 1n,
              execution: { result: "return", returnData: new Uint8Array() },
            },
          },
        },
      }) as never,
    );
    await expect(f.fund()).rejects.toThrow("Funding stopped");
    const saved = Object.values(f.disk().airdrops)[0];
    expect(saved).toMatchObject({ hash: toBase58(hash), blockHeight: "4" });
    expect(JSON.parse(saved.response!)).toEqual(raw);
    await expect(f.fund()).resolves.toEqual({ hash: toBase58(hash) });
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(1);
  });

  it("keeps the known commitment height when observation stops", async () => {
    const f = fixture();
    f.client.waitForTransactionReceipt.mockRejectedValueOnce(
      new ThruputError("transactionOutcomeUnknown", "Observation stopped", {
        transaction: { hash, outcome: "unknown", reason: "timeout" },
        context: {
          knownCommitment: {
            transactionHash: hash,
            networkHash: new Uint8Array(32),
            blockHeight: 5n,
          },
        },
      }),
    );
    await expect(f.fund()).rejects.toThrow("Observation stopped");
    expect(Object.values(f.disk().airdrops)[0]).toMatchObject({
      hash: toBase58(hash),
      blockHeight: "5",
    });
    await expect(f.fund()).resolves.toEqual({ hash: toBase58(hash) });
    expect(f.client.requestAirdropAttempt).toHaveBeenCalledTimes(1);
  });

  it("does not request funds if the attempt cannot be saved", async () => {
    const f = fixture();
    f.write.mockRejectedValueOnce(new Error("quota"));
    await expect(f.fund()).rejects.toThrow("quota");
    expect(f.client.requestAirdropAttempt).not.toHaveBeenCalled();
  });
});
