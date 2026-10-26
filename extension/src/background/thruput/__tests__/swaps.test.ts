import { randomUUID } from "node:crypto";
import { Keypair } from "stellar-sdk";
import {
  createPubkeyAccount,
  createTransaction,
  Ed25519Signer,
  signTransaction,
  serializeSignedTransaction,
  hashSignedTransaction,
  toHex0x,
  toBase58,
  deserializeSignedTransaction,
  UnsupportedRpcValue,
  type ThruputClient,
  type TransactionReceipt,
} from "@thruputchain/client";
import {
  blockHeight,
  gasAmount,
  networkHash,
  sha256Hash,
} from "@thruputchain/protocol";
import { thruputAccount } from "thruput/accounts";
import { ThruputOutcome } from "thruput/types";
import { ThruputNetwork } from "thruput/networks";
import {
  SwapPhase,
  type SwapDeployment,
  type SwapQuote,
} from "thruput/swap/types";
import { swapInvocation, processingInvocation } from "thruput/swap/invocations";
import { ThruputSwaps } from "../swaps";
import { saveThruputObservation } from "../outcome";
import { ThruputStore, defaultThruputStorage } from "../storage";

const identifier = (byte: string) =>
  toBase58(new Uint8Array(32).fill(parseInt(byte.repeat(2), 16)));
const seed = new Uint8Array(32).fill(7);
const account = createPubkeyAccount({ signer: new Ed25519Signer(seed) });
const wire = thruputAccount(
  Keypair.fromRawEd25519Seed(Buffer.from(seed)).publicKey(),
  "Fixture",
);
const deployment: SwapDeployment = {
  version: 1,
  network: ThruputNetwork.LOCALNET,
  networkHash: "1".repeat(32),
  factory: identifier("1"),
  router: identifier("2"),
  handler: identifier("3"),
  driver: identifier("4"),
  tokens: [
    { address: identifier("5"), symbol: "A", decimals: 2 },
    { address: identifier("6"), symbol: "B", decimals: 2 },
  ],
};
const pair = {
  tokenIn: deployment.tokens[0].address,
  tokenOut: deployment.tokens[1].address,
};
const transaction = (
  nonce: bigint,
  invocation = processingInvocation(wire.address, deployment),
) =>
  createTransaction({
    invocation,
    uniquifier: { nonce, block_expiry_height: blockHeight(100n) },
    contracts_to_deploy: [],
    auth_claim: account.authClaim,
  });
const receipt = (hash: Uint8Array): TransactionReceipt => ({
  transactionHash: sha256Hash(hash),
  blockHeight: blockHeight(2n),
  execution: { result: "return" as const, returnData: new Uint8Array() },
  events: [],
  gasUsed: gasAmount(1n),
});

const fixture = () => {
  let disk = {
    ...defaultThruputStorage(),
    network: ThruputNetwork.LOCALNET,
    networkHash: deployment.networkHash,
  };
  const store = new ThruputStore({
    read: async () => structuredClone(disk),
    write: async (next) => {
      disk = structuredClone(next);
    },
  });
  const committed = new Set<string>();
  const client = {
    getChainTip: jest.fn(async () => ({ blockHeight: 1n })),
    sendTransaction: jest.fn(async (tx) => {
      const hash = hashSignedTransaction(
        deserializeSignedTransaction(tx.signedTransaction),
      );
      expect(disk.outgoing.some((item) => item.hash === toBase58(hash))).toBe(
        true,
      );
      expect(
        disk.swaps?.some(
          (item) =>
            item.enqueue?.hash === toBase58(hash) ||
            item.processing.some((step) => step.hash === toBase58(hash)),
        ),
      ).toBe(true);
      committed.add(toBase58(hash));
      return { admission: "accepted", transactionHash: hash };
    }),
    waitForTransactionReceipt: jest.fn(async (hash) => receipt(hash)),
    getTransactionReceipt: jest.fn(async ({ transactionHash }) =>
      committed.has(toBase58(transactionHash))
        ? receipt(transactionHash)
        : null,
    ),
    getTransactionStatus: jest.fn<
      ReturnType<ThruputClient["getTransactionStatus"]>,
      Parameters<ThruputClient["getTransactionStatus"]>
    >(async () => ({ status: "unknown" })),
  };
  const deps = {
    deployments: jest.fn(async () => [structuredClone(deployment)]),
    connect: jest.fn(async () => client as unknown as ThruputClient),
    snapshot: jest.fn(async () => ({
      height: 1n,
      reserves: [1000000n, 1000000n] as const,
      balances: [10000n, 10000n] as const,
      allowance: 0n,
    })),
    enqueue: jest.fn(async (_client, _account, quote: SwapQuote) =>
      transaction(1n, swapInvocation(quote)),
    ),
    crank: jest.fn(
      async (
        _client,
        selectedAccount: { address: string },
        selectedPool: SwapDeployment,
      ) =>
        transaction(
          2n,
          processingInvocation(selectedAccount.address, selectedPool),
        ),
    ),
    sign: jest.fn(async (tx) => {
      const signed = await signTransaction(
        tx,
        account.signers,
        networkHash(sha256Hash(new Uint8Array(32))),
      );
      return {
        signedTransaction: toHex0x(serializeSignedTransaction(signed)),
        hash: toBase58(hashSignedTransaction(signed)),
      };
    }),
    queuedId: jest.fn(() => identifier("7")),
    execution: jest.fn(async (_client, record) =>
      record.processing.length
        ? {
            phase: SwapPhase.COMPLETED,
            outputAmount: record.quote.amountOut,
            executionHash: record.processing[0].hash,
          }
        : {},
    ),
  };
  const engine = new ThruputSwaps(store, deps);
  return {
    engine,
    deps,
    client,
    store,
    disk: () => disk,
    authorize: jest.fn(async () => "session"),
  };
};
beforeEach(() => {
  Object.defineProperty(crypto, "randomUUID", {
    value: randomUUID,
    configurable: true,
  });
});

describe("native Thruput swap authorization and recovery", () => {
  it("does not copy discovered swap tokens into the manual token list", async () => {
    const f = fixture();
    await f.store.update((next) => {
      next.discoveredTokens = { [deployment.networkHash]: deployment.tokens };
    });
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const result = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(result.phase).toBe(SwapPhase.COMPLETED);
    expect(f.disk().tokens[deployment.networkHash] || []).toEqual([]);
  });

  it("confirms a newly discovered pool with a full manual token list before portfolio refresh", async () => {
    const f = fixture();
    const manual = Array.from({ length: 64 }, (_, index) => ({
      address: toBase58(new Uint8Array(32).fill(index + 100)),
      symbol: "M",
      decimals: 6,
    }));
    await f.store.update((next) => {
      next.tokens[deployment.networkHash] = manual;
    });
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const result = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(result.phase).toBe(SwapPhase.COMPLETED);
    expect(f.disk().tokens[deployment.networkHash]).toEqual(manual);
    expect(f.disk().discoveredTokens?.[deployment.networkHash]).toEqual(
      deployment.tokens,
    );
  });

  it("retains Activity observations after outgoing history is removed", async () => {
    const f = fixture();
    f.client.sendTransaction.mockRejectedValueOnce(new Error("Disconnected"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    await f.engine.confirm(deployment, wire, quote.id, 1, f.authorize);
    const hash = f.disk().swaps![0].enqueue!.hash;
    await saveThruputObservation(f.store, deployment.networkHash, hash, {
      blockHeight: "2",
      execution: "unfamiliar",
      outcome: ThruputOutcome.UNKNOWN,
    });
    await f.store.update((next) => {
      next.outgoing = [];
    });
    expect(f.disk().swaps![0].enqueue).toMatchObject({
      blockHeight: "2",
      execution: "unfamiliar",
    });
    const restarted = new ThruputSwaps(f.store, f.deps);
    await restarted.retry(deployment, wire, quote.id, f.authorize);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
  });
  it("keeps an unfamiliar committed result unresolved without processing the queue", async () => {
    const f = fixture();
    f.client.getTransactionReceipt.mockImplementation(
      async ({ transactionHash }) => ({
        ...receipt(transactionHash),
        execution: new UnsupportedRpcValue({ result: "future" }),
      }),
    );
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const progress = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(progress.phase).toBe(SwapPhase.ENQUEUE_UNKNOWN);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
    expect(f.deps.crank).not.toHaveBeenCalled();
    expect(f.disk().outgoing[0]).toMatchObject({
      outcome: ThruputOutcome.UNKNOWN,
      blockHeight: "2",
    });
    expect(f.disk().outgoing[0].execution).toContain("future");
    await f.store.update((next) => {
      next.outgoing = [];
    });
    await f.engine.retry(deployment, wire, quote.id, f.authorize);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])(
    "keeps dropped scheduler attempts unresolved (processing: %s)",
    async (processing) => {
      const f = fixture();
      const send = f.client.sendTransaction.getMockImplementation()!;
      f.client.sendTransaction.mockImplementation(async (tx) => {
        if (!processing || f.deps.crank.mock.calls.length)
          throw new Error("Submission outcome unknown");
        return send(tx);
      });
      const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
      const pending = await f.engine.confirm(
        deployment,
        wire,
        quote.id,
        1,
        f.authorize,
      );
      expect(pending.phase).toBe(
        processing ? SwapPhase.PROCESSING_UNKNOWN : SwapPhase.ENQUEUE_UNKNOWN,
      );
      const hash = processing
        ? pending.processingHashes[0]
        : pending.enqueueHash;
      expect(
        f.disk().outgoing.find((item) => item.hash === hash)?.outcome,
      ).toBe(ThruputOutcome.UNKNOWN);
      f.client.getTransactionStatus.mockResolvedValue({
        status: "dropped",
        error: { source: "scheduler", code: 1 },
      });
      f.deps.execution.mockResolvedValue({});
      const observed = await f.engine.observe(quote.id);
      expect(observed.phase).toBe(
        processing ? SwapPhase.PROCESSING_UNKNOWN : SwapPhase.ENQUEUE_UNKNOWN,
      );
      expect(
        f.disk().outgoing.find((item) => item.hash === hash)?.outcome,
      ).toBe(ThruputOutcome.UNKNOWN);
      expect(
        f
          .disk()
          .outgoing.some((item) => item.outcome === ThruputOutcome.UNKNOWN),
      ).toBe(true);
    },
  );

  it("keeps recovery records available when discovery fails and blocks signing", async () => {
    const f = fixture();
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    await f.engine.confirm(deployment, wire, quote.id, 1, f.authorize);
    const next = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    f.deps.deployments.mockRejectedValue(new Error("RPC unavailable"));
    const info = await f.engine.info(deployment, wire);
    expect(info.pools).toEqual([]);
    expect(info.discoveryError).toBe(
      "Swap pools could not be loaded. Try again.",
    );
    expect(info.records).toHaveLength(1);
    expect(info.records[0].id).toBe(quote.id);
    f.deps.sign.mockClear();
    await expect(
      f.engine.confirm(deployment, wire, next.id, 1, f.authorize),
    ).rejects.toThrow("RPC unavailable");
    expect(f.deps.sign).not.toHaveBeenCalled();
  });

  it("selects and executes the configured pool for the requested token pair", async () => {
    const f = fixture();
    const other: SwapDeployment = {
      ...deployment,
      handler: identifier("a"),
      driver: identifier("b"),
      tokens: [
        deployment.tokens[0],
        { address: identifier("8"), symbol: "C", decimals: 2 },
      ],
    };
    f.deps.deployments.mockResolvedValue([deployment, other]);
    const quoted = await f.engine.quote(
      deployment,
      wire,
      { tokenIn: identifier("5"), tokenOut: identifier("8") },
      "1",
      50,
      1,
    );
    expect(quoted.deployment).toEqual(other);
    expect(
      (await f.engine.confirm(deployment, wire, quoted.id, 1, f.authorize))
        .phase,
    ).toBe(SwapPhase.COMPLETED);
    expect(f.deps.crank).toHaveBeenCalledWith(expect.anything(), wire, other);
    await expect(
      f.engine.quote(
        deployment,
        wire,
        { tokenIn: identifier("6"), tokenOut: identifier("8") },
        "1",
        50,
        1,
      ),
    ).rejects.toThrow("No direct pool");
  });

  it("keeps the latest displayed quote valid when an older request finishes last", async () => {
    const f = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const snapshot = f.deps.snapshot.getMockImplementation()!;
    f.deps.snapshot.mockImplementationOnce(async () => {
      await gate;
      return snapshot();
    });
    const old = f.engine.quote(deployment, wire, pair, "1", 50, 1);
    // Let the first call reach its deliberately delayed snapshot.
    await Promise.resolve();
    const latest = await f.engine.quote(deployment, wire, pair, "2", 50, 1);
    release();
    await old;
    expect(
      (await f.engine.confirm(deployment, wire, latest.id, 1, f.authorize))
        .phase,
    ).toBe(SwapPhase.COMPLETED);
  });
  it("persists both hashes before broadcast and signs two steps for one review", async () => {
    const f = fixture();
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const result = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(result.phase).toBe(SwapPhase.COMPLETED);
    expect(result.processingHashes).toHaveLength(1);
    expect(f.deps.sign).toHaveBeenCalledTimes(2);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(2);
    expect(result).not.toHaveProperty("enqueue");
    expect(result).not.toHaveProperty("processing");
    await expect(
      f.engine.confirm(deployment, wire, quote.id, 1, f.authorize),
    ).rejects.toThrow("expired");
  });

  it("does not report an enqueue or processing receipt as swap completion", async () => {
    const f = fixture();
    f.deps.execution.mockResolvedValue({});
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    expect(
      (await f.engine.confirm(deployment, wire, quote.id, 1, f.authorize))
        .phase,
    ).toBe(SwapPhase.QUEUED);
  });

  it("pauses after lock and resumes only processing after a worker restart", async () => {
    const f = fixture();
    let locked = false;
    const submit = f.client.sendTransaction.getMockImplementation()!;
    f.client.sendTransaction.mockImplementation(async (tx) => {
      const hash = await submit(tx);
      locked = true;
      return hash;
    });
    f.authorize.mockImplementation(async () => {
      if (locked) throw new Error("Wallet locked");
      return "session";
    });
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const paused = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(paused.phase).toBe(SwapPhase.QUEUED);
    expect(f.deps.sign).toHaveBeenCalledTimes(1);
    const restarted = new ThruputSwaps(f.store, f.deps);
    await restarted.info(deployment, wire);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
    locked = false;
    expect(
      (await restarted.resume(deployment, wire, paused.id, f.authorize)).phase,
    ).toBe(SwapPhase.COMPLETED);
    expect(f.deps.enqueue).toHaveBeenCalledTimes(1);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(2);
  });

  it("keeps a lost submission unresolved and never automatically replaces it", async () => {
    const f = fixture();
    f.client.sendTransaction.mockRejectedValue(new Error("Connection lost"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const result = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(result.phase).toBe(SwapPhase.ENQUEUE_UNKNOWN);
    const restarted = new ThruputSwaps(f.store, f.deps);
    await restarted.info(deployment, wire);
    await expect(
      restarted.resume(deployment, wire, result.id, f.authorize),
    ).rejects.toThrow("original transaction");
    const next = await restarted.quote(deployment, wire, pair, "1", 50, 2);
    await expect(
      restarted.confirm(deployment, wire, next.id, 2, f.authorize),
    ).rejects.toThrow("pending swap");
    expect(f.deps.sign).toHaveBeenCalledTimes(1);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
  });

  it("rejects stale session, account, and allowance before signing", async () => {
    const f = fixture();
    let quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    await expect(
      f.engine.confirm(deployment, wire, quote.id, 2, f.authorize),
    ).rejects.toThrow("expired");
    quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    await expect(
      f.engine.confirm(
        deployment,
        { ...wire, address: identifier("9") },
        quote.id,
        1,
        f.authorize,
      ),
    ).rejects.toThrow("expired");
    quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    f.deps.snapshot.mockResolvedValue({
      height: 1n,
      reserves: [1000000n, 1000000n],
      balances: [10000n, 10000n],
      allowance: 1n,
    });
    await expect(
      f.engine.confirm(deployment, wire, quote.id, 1, f.authorize),
    ).rejects.toThrow("conditions changed");
    expect(f.deps.sign).not.toHaveBeenCalled();
  });

  it("retries only the original signed bytes after an explicit new confirmation", async () => {
    const f = fixture();
    const send = f.client.sendTransaction.getMockImplementation()!;
    f.client.sendTransaction.mockRejectedValueOnce(new Error("Response lost"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const unknown = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(unknown.phase).toBe(SwapPhase.ENQUEUE_UNKNOWN);
    f.client.sendTransaction.mockImplementation(send);
    const restored = new ThruputSwaps(f.store, f.deps);
    const result = await restored.retry(
      deployment,
      wire,
      unknown.id,
      f.authorize,
    );
    expect(result.phase).toBe(SwapPhase.COMPLETED);
    expect(result.enqueueHash).toBe(unknown.enqueueHash);
    expect(f.deps.enqueue).toHaveBeenCalledTimes(1);
    expect(f.deps.sign).toHaveBeenCalledTimes(2);
    expect(
      toBase58(
        hashSignedTransaction(
          deserializeSignedTransaction(
            f.client.sendTransaction.mock.calls[0][0].signedTransaction,
          ),
        ),
      ),
    ).toBe(
      toBase58(
        hashSignedTransaction(
          deserializeSignedTransaction(
            f.client.sendTransaction.mock.calls[1][0].signedTransaction,
          ),
        ),
      ),
    );
  });

  it("keeps an expired unknown hash and refuses to create a replacement", async () => {
    const f = fixture();
    f.client.sendTransaction.mockRejectedValue(new Error("Connection lost"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const unknown = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    f.client.getChainTip.mockResolvedValue({ blockHeight: 101n });
    const result = await f.engine.retry(
      deployment,
      wire,
      unknown.id,
      f.authorize,
    );
    expect(result.phase).toBe(SwapPhase.ENQUEUE_UNKNOWN);
    expect(result.diagnostic).toMatch(/expired/);
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
    expect(f.deps.enqueue).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed crank queued and prepares no second swap when processing is retried", async () => {
    const f = fixture();
    f.deps.crank
      .mockResolvedValueOnce(transaction(2n))
      .mockResolvedValueOnce(transaction(3n));
    const getReceipt = f.client.getTransactionReceipt.getMockImplementation()!;
    f.client.getTransactionReceipt.mockImplementation(async (hash) => {
      const result = await getReceipt(hash);
      return result && f.client.sendTransaction.mock.calls.length === 2
        ? { ...result, execution: { result: "fault" } }
        : result;
    });
    f.deps.execution.mockImplementation(async (_client, record) =>
      record.processing.length > 1
        ? {
            phase: SwapPhase.COMPLETED,
            outputAmount: record.quote.amountOut,
            executionHash: record.processing[1].hash,
          }
        : {},
    );
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const queued = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(queued.phase).toBe(SwapPhase.QUEUED);
    expect(
      (await f.engine.resume(deployment, wire, queued.id, f.authorize)).phase,
    ).toBe(SwapPhase.COMPLETED);
    expect(f.deps.enqueue).toHaveBeenCalledTimes(1);
    expect(f.deps.crank).toHaveBeenCalledTimes(2);
  });

  it("fails closed when deployment validation fails after a quote", async () => {
    const f = fixture();
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    f.deps.snapshot.mockRejectedValue(new Error("Deployment reset"));
    expect(
      (await f.engine.info(deployment, wire)).pools[0].balances,
    ).toBeNull();
    await expect(
      f.engine.confirm(deployment, wire, quote.id, 1, f.authorize),
    ).rejects.toThrow("Deployment reset");
    expect(f.deps.sign).not.toHaveBeenCalled();
  });

  it("rejects damaged signed recovery evidence instead of broadcasting it", async () => {
    const f = fixture();
    f.client.sendTransaction.mockRejectedValue(new Error("Connection lost"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    await f.engine.confirm(deployment, wire, quote.id, 1, f.authorize);
    f.disk().swaps![0].enqueue!.hash = identifier("9");
    await expect(f.store.read()).rejects.toThrow("evidence is damaged");
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
  });
  it("rejects a recovery review that no longer describes its signed transaction", async () => {
    const f = fixture();
    f.client.sendTransaction.mockRejectedValue(new Error("Connection lost"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    await f.engine.confirm(deployment, wire, quote.id, 1, f.authorize);
    f.disk().swaps![0].quote.amountIn = "101";
    await expect(f.store.read()).rejects.toThrow("recorded intent");
    expect(f.client.sendTransaction).toHaveBeenCalledTimes(1);
  });
  it("allows only one concurrent queue-processing recovery", async () => {
    const f = fixture();
    f.deps.crank.mockRejectedValueOnce(new Error("Temporarily unavailable"));
    const quote = await f.engine.quote(deployment, wire, pair, "1", 50, 1);
    const queued = await f.engine.confirm(
      deployment,
      wire,
      quote.id,
      1,
      f.authorize,
    );
    expect(queued.phase).toBe(SwapPhase.QUEUED);
    let release!: () => void;
    let reached!: () => void;
    const ready = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const snapshot = f.deps.snapshot.getMockImplementation()!;
    f.deps.snapshot.mockImplementationOnce(async () => {
      reached();
      await gate;
      return snapshot();
    });
    const first = f.engine.resume(deployment, wire, queued.id, f.authorize);
    await ready;
    await expect(
      f.engine.resume(deployment, wire, queued.id, f.authorize),
    ).rejects.toThrow("already processing");
    release();
    expect((await first).phase).toBe(SwapPhase.COMPLETED);
    expect(f.deps.sign).toHaveBeenCalledTimes(2);
  });
});
