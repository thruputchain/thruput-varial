import {
  deserializeSignedTransaction,
  fromHex0x,
  hashFromBase58,
  fixedFromBase58,
  toBase58,
  parseUnits,
  type Transaction,
} from "@thruputchain/client";
import type { WalletAccount } from "@thruputchain/client/provider";
import {
  encodeEvidence,
  receiptOutcome,
  submitThruputTransaction,
  observationBlockHeight,
  saveThruputObservation,
} from "./outcome";
import { swapDeploymentKey } from "thruput/swap/deployment";
import { loadSwapDeployments } from "./swapDiscovery";
import { quoteExactInput } from "thruput/swap/quote";
import { isSwapTerminal, blocksSwap } from "thruput/swap/record";
import {
  SwapPhase,
  type SwapDeployment,
  type SwapInfo,
  type SwapProgress,
  type SwapQuote,
  type SwapRecord,
  type SwapPair,
  type SwapPoolInfo,
} from "thruput/swap/types";
import type { ThruputNetworkSelection } from "thruput/networks";
import { ThruputOutcome, type ThruputOutgoing } from "thruput/types";
import { connectThruput } from "./network";
import { signThruputTransaction } from "./vault";
import { ThruputStore } from "./storage";
import {
  readSwapSnapshot,
  prepareSwapEnqueue,
  prepareSwapCrank,
  queuedRequestId,
  observeSwapExecution,
} from "./swapChain";

const QUOTE_TTL_MS = 30_000;
const OBSERVATION_TIMEOUT_MS = 20_000;
type Authorize = () => Promise<string>;
const defaults = {
  connect: connectThruput,
  sign: signThruputTransaction,
  deployments: loadSwapDeployments,
  snapshot: readSwapSnapshot,
  enqueue: prepareSwapEnqueue,
  crank: prepareSwapCrank,
  queuedId: queuedRequestId,
  execution: observeSwapExecution,
};
const evidenceKey = (record: SwapRecord) =>
  `${record.phase}:${record.enqueue?.hash}:${record.processing.at(-1)?.hash}`;

export class ThruputSwaps {
  private readonly quotes = new Map<
    string,
    { quote: SwapQuote; epoch: number }
  >();
  private readonly running = new Set<string>();
  private readonly deps: typeof defaults;
  constructor(
    private readonly store: ThruputStore,
    dependencies: Partial<typeof defaults> = {},
  ) {
    this.deps = { ...defaults, ...dependencies };
  }

  invalidate() {
    this.quotes.clear();
  }

  private progress(record: SwapRecord): SwapProgress {
    const { enqueue, processing, ...publicData } = record;
    return {
      ...publicData,
      running: this.running.has(record.id),
      enqueueHash: enqueue?.hash,
      processingHashes: processing.map((tx) => tx.hash),
    };
  }

  private async record(id: string) {
    const result = (await this.store.read()).swaps?.find(
      (item) => item.id === id,
    );
    if (!result) throw new Error("Swap record not found");
    return result;
  }

  private async patch(record: SwapRecord, update: Partial<SwapRecord>) {
    await this.store.update((next) => {
      const current = next.swaps?.find((item) => item.id === record.id);
      if (current && evidenceKey(current) === evidenceKey(record))
        Object.assign(current, update);
    });
    return this.record(record.id);
  }

  async info(
    selection: ThruputNetworkSelection,
    account: WalletAccount,
  ): Promise<SwapInfo> {
    const records =
      (await this.store.read()).swaps?.filter(
        (item) => item.quote.account === account.address,
      ) || [];
    const observed = await Promise.all(
      records.map(async (record) => {
        if (isSwapTerminal(record) || this.running.has(record.id))
          return record;
        try {
          return await this.observe(record.id);
        } catch {
          return record;
        }
      }),
    );
    const recordsView = observed.map((record) => this.progress(record));
    let deployments: SwapDeployment[];
    try {
      deployments = await this.deps.deployments(selection);
    } catch {
      return {
        pools: [],
        records: recordsView,
        discoveryError: "Swap pools could not be loaded. Try again.",
      };
    }
    const pools: SwapPoolInfo[] = [];
    for (let offset = 0; offset < deployments.length; offset += 4) {
      pools.push(
        ...(await Promise.all(
          deployments
            .slice(offset, offset + 4)
            .map(async (deployment): Promise<SwapPoolInfo> => {
              try {
                const client = await this.deps.connect(deployment);
                const snapshot = await this.deps.snapshot(
                  client,
                  deployment,
                  account.address,
                  0,
                );
                return {
                  deployment,
                  balances: [
                    snapshot.balances[0].toString(),
                    snapshot.balances[1].toString(),
                  ],
                };
              } catch {
                return { deployment, balances: null };
              }
            }),
        )),
      );
    }
    return { pools, records: recordsView };
  }

  async quote(
    selection: ThruputNetworkSelection,
    account: WalletAccount,
    pair: SwapPair,
    amount: string,
    slippageBps: number,
    epoch: number,
  ): Promise<SwapQuote> {
    const deployment = (await this.deps.deployments(selection)).find(
      (pool) =>
        pair.tokenIn !== pair.tokenOut &&
        pool.tokens.some((token) => token.address === pair.tokenIn) &&
        pool.tokens.some((token) => token.address === pair.tokenOut),
    );
    if (!deployment)
      throw new Error("No direct pool is available for this pair");
    const inputIndex = deployment.tokens[0].address === pair.tokenIn ? 0 : 1;
    const client = await this.deps.connect(deployment);
    const snapshot = await this.deps.snapshot(
      client,
      deployment,
      account.address,
      inputIndex,
    );
    const amountIn = parseUnits(amount, deployment.tokens[inputIndex].decimals);
    if (amountIn > snapshot.balances[inputIndex])
      throw new Error("Insufficient token balance");
    const result = quoteExactInput(
      amountIn,
      snapshot.reserves[inputIndex],
      snapshot.reserves[1 - inputIndex],
      slippageBps,
    );
    const quote: SwapQuote = {
      id: crypto.randomUUID(),
      account: account.address,
      deployment,
      inputIndex,
      amountIn: amountIn.toString(),
      amountOut: result.amountOut.toString(),
      minimumOut: result.minimumOut.toString(),
      allowance: snapshot.allowance.toString(),
      allowanceIncrease: (snapshot.allowance < amountIn
        ? amountIn - snapshot.allowance
        : 0n
      ).toString(),
      priceImpactBps: result.priceImpactBps.toString(),
      slippageBps,
      expiresAt: Date.now() + QUOTE_TTL_MS,
    };
    for (const [id, entry] of this.quotes)
      if (entry.quote.expiresAt < Date.now()) this.quotes.delete(id);
    // Live requests may complete out of order. Retain recent quotes so an older
    // response cannot invalidate the newer quote currently displayed by the UI.
    if (this.quotes.size >= 64)
      this.quotes.delete(this.quotes.keys().next().value!);
    this.quotes.set(quote.id, { quote, epoch });
    return structuredClone(quote);
  }

  async confirm(
    selection: ThruputNetworkSelection,
    account: WalletAccount,
    id: string,
    epoch: number,
    authorize: Authorize,
  ): Promise<SwapProgress> {
    const entry = this.quotes.get(id);
    this.quotes.delete(id);
    if (
      !entry ||
      entry.epoch !== epoch ||
      entry.quote.account !== account.address ||
      entry.quote.expiresAt < Date.now()
    )
      throw new Error("Swap quote expired. Wait for an updated quote.");
    const { quote } = entry;
    await this.requireDeployment(selection, quote.deployment);
    await authorize();
    const client = await this.deps.connect(quote.deployment);
    const current = await this.deps.snapshot(
      client,
      quote.deployment,
      account.address,
      quote.inputIndex,
    );
    const fresh = quoteExactInput(
      BigInt(quote.amountIn),
      current.reserves[quote.inputIndex],
      current.reserves[1 - quote.inputIndex],
      quote.slippageBps,
    );
    if (
      Date.now() > quote.expiresAt ||
      current.allowance.toString() !== quote.allowance ||
      current.balances[quote.inputIndex] < BigInt(quote.amountIn) ||
      fresh.amountOut < BigInt(quote.minimumOut)
    )
      throw new Error(
        "Swap conditions changed. Check the updated quote and try again.",
      );
    await authorize();
    const record: SwapRecord = {
      id,
      quote,
      phase: SwapPhase.REVIEWED,
      createdAt: Date.now(),
      processing: [],
    };
    this.running.add(id);
    try {
      await this.store.update((next) => {
        next.swaps ||= [];
        if (
          next.swaps.some(
            (item) =>
              item.quote.account === account.address &&
              blocksSwap(item, quote.deployment),
          )
        )
          throw new Error("Resolve the pending swap before starting another");
        if (next.swaps.length >= 128)
          throw new Error("Remove old swap records before continuing");
        next.swaps.push(record);
        const tokens = (next.tokens[quote.deployment.networkHash] ||= []);
        for (const token of quote.deployment.tokens)
          if (
            !tokens.some((existing) => existing.address === token.address) &&
            !next.discoveredTokens?.[quote.deployment.networkHash]?.some(
              (existing) => existing.address === token.address,
            )
          ) {
            if (tokens.length >= 64) throw new Error("Token limit reached");
            tokens.push(token);
          }
      });
      try {
        const tx = await this.deps.enqueue(client, account, quote);
        await this.signAndSend(record, tx, false, authorize);
        await this.waitForReceipt(id, false);
        if ((await this.record(id)).phase === SwapPhase.QUEUED)
          await this.process(id, selection, account, authorize);
      } catch (error) {
        await this.diagnostic(id, error);
      }
    } finally {
      this.running.delete(id);
    }
    return this.progress(await this.record(id));
  }

  private async requireDeployment(
    selection: ThruputNetworkSelection,
    expected: SwapDeployment,
  ) {
    const active = await this.deps.deployments(selection);
    if (
      !active.some(
        (pool) => swapDeploymentKey(pool) === swapDeploymentKey(expected),
      )
    )
      throw new Error("Select the original swap deployment to continue");
  }

  private async signAndSend(
    record: SwapRecord,
    tx: Transaction,
    processing: boolean,
    authorize: Authorize,
  ) {
    const client = await this.deps.connect(record.quote.deployment);
    const sessionKey = await authorize();
    const signed = await this.deps.sign(
      tx,
      record.quote.account,
      fixedFromBase58(record.quote.deployment.networkHash, 32),
      sessionKey,
    );
    await authorize();
    await this.store.update((next) => {
      const current = next.swaps?.find((item) => item.id === record.id);
      if (!current || evidenceKey(current) !== evidenceKey(record))
        throw new Error("Swap state changed");
      if (next.outgoing.length >= 128)
        throw new Error("Review old transaction records before sending");
      if (processing) {
        current.processing.push(signed);
        current.phase = SwapPhase.PROCESSING_UNKNOWN;
      } else {
        current.enqueue = signed;
        current.phase = SwapPhase.ENQUEUE_UNKNOWN;
      }
      current.diagnostic = undefined;
      next.outgoing.push({
        network: record.quote.deployment.network,
        networkHash: record.quote.deployment.networkHash,
        account: record.quote.account,
        hash: signed.hash,
        signedTransaction: signed.signedTransaction,
        createdAt: Date.now(),
        outcome: ThruputOutcome.UNKNOWN,
      });
    });
    await authorize();
    await submitThruputTransaction(client, this.store, {
      ...signed,
      networkHash: record.quote.deployment.networkHash,
    });
  }

  private async process(
    id: string,
    selection: ThruputNetworkSelection,
    account: WalletAccount,
    authorize: Authorize,
  ) {
    const record = await this.observe(id);
    if (record.phase !== SwapPhase.QUEUED) return;
    await this.requireDeployment(selection, record.quote.deployment);
    if (record.processing.length >= 8)
      throw new Error(
        "Queue processing limit reached. Check the original request.",
      );
    await authorize();
    const client = await this.deps.connect(record.quote.deployment);
    await this.deps.snapshot(
      client,
      record.quote.deployment,
      account.address,
      record.quote.inputIndex,
      record.receiptHeight === undefined
        ? undefined
        : BigInt(record.receiptHeight),
    );
    const tx = await this.deps.crank(client, account, record.quote.deployment);
    await this.signAndSend(record, tx, true, authorize);
    await this.waitForReceipt(id, true);
    await this.observe(id);
  }

  async resume(
    selection: ThruputNetworkSelection,
    account: WalletAccount,
    id: string,
    authorize: Authorize,
  ): Promise<SwapProgress> {
    const record = await this.record(id);
    if (record.quote.account !== account.address)
      throw new Error("Wrong swap account");
    await this.requireDeployment(selection, record.quote.deployment);
    if (record.phase !== SwapPhase.QUEUED)
      throw new Error("Check the original transaction before processing again");
    if (this.running.has(id)) throw new Error("Swap is already processing");
    this.running.add(id);
    try {
      await this.process(id, selection, account, authorize);
    } catch (error) {
      await this.diagnostic(id, error);
    } finally {
      this.running.delete(id);
    }
    return this.progress(await this.record(id));
  }

  private async diagnostic(id: string, error: unknown) {
    const record = await this.record(id);
    const blockHeight = observationBlockHeight(error);
    if (blockHeight !== undefined) {
      const hash =
        record.phase === SwapPhase.PROCESSING_UNKNOWN
          ? record.processing.at(-1)?.hash
          : record.enqueue?.hash;
      if (hash) await this.saveObservation(record, hash, { blockHeight });
    }
    if (isSwapTerminal(record)) return;
    await this.patch(record, {
      ...(record.phase === SwapPhase.REVIEWED
        ? { phase: SwapPhase.FAILED }
        : {}),
      diagnostic: (error instanceof Error
        ? error.message
        : "Swap request failed"
      ).slice(0, 1024),
    });
  }

  async retry(
    selection: ThruputNetworkSelection,
    account: WalletAccount,
    id: string,
    authorize: Authorize,
  ): Promise<SwapProgress> {
    let record = await this.record(id);
    if (record.quote.account !== account.address)
      throw new Error("Wrong swap account");
    await this.requireDeployment(selection, record.quote.deployment);
    if (this.running.has(id)) throw new Error("Swap is already processing");
    this.running.add(id);
    try {
      await authorize();
      record = await this.observe(id);
      if (
        record.phase === SwapPhase.ENQUEUE_UNKNOWN ||
        record.phase === SwapPhase.PROCESSING_UNKNOWN
      ) {
        const processing = record.phase === SwapPhase.PROCESSING_UNKNOWN;
        const tx = processing ? record.processing.at(-1)! : record.enqueue!;
        if (tx.blockHeight !== undefined)
          throw new Error(
            "Check the original transaction before processing again",
          );
        const client = await this.deps.connect(record.quote.deployment);
        const status = await client.getTransactionStatus({
          transactionHash: hashFromBase58(tx.hash),
        });
        if (
          !("status" in status) ||
          (status.status !== "unknown" && status.status !== "recentFailure")
        )
          throw new Error(
            "Check the original transaction before processing again",
          );
        const signed = deserializeSignedTransaction(
          fromHex0x(tx.signedTransaction),
        );
        if (
          (await client.getChainTip({})).blockHeight >=
          signed.tx.uniquifier.block_expiry_height
        )
          throw new Error(
            "The original transaction expired. It will not be replaced automatically.",
          );
        await this.deps.snapshot(
          client,
          record.quote.deployment,
          account.address,
          record.quote.inputIndex,
        );
        await authorize();
        await submitThruputTransaction(client, this.store, {
          ...tx,
          networkHash: record.quote.deployment.networkHash,
        });
        await this.waitForReceipt(id, processing);
      }
      record = await this.observe(id);
      if (record.phase === SwapPhase.QUEUED && record.processing.length === 0)
        await this.process(id, selection, account, authorize);
    } catch (error) {
      await this.diagnostic(id, error);
    } finally {
      this.running.delete(id);
    }
    return this.progress(await this.record(id));
  }

  private async waitForReceipt(id: string, processing: boolean) {
    const record = await this.record(id);
    const tx = processing ? record.processing.at(-1) : record.enqueue;
    if (!tx) throw new Error("Swap transaction evidence is missing");
    const client = await this.deps.connect(record.quote.deployment);
    await client.waitForTransactionReceipt(hashFromBase58(tx.hash), {
      timeoutMs: OBSERVATION_TIMEOUT_MS,
      expectedNetworkHash: hashFromBase58(record.quote.deployment.networkHash),
    });
    await this.observe(id);
  }

  private async saveObservation(
    record: SwapRecord,
    hash: string,
    observation: Pick<ThruputOutgoing, "blockHeight" | "execution"> & {
      outcome?: ThruputOutcome;
    },
  ) {
    await saveThruputObservation(
      this.store,
      record.quote.deployment.networkHash,
      hash,
      observation,
    );
  }

  async observe(id: string): Promise<SwapRecord> {
    let record = await this.record(id);
    if (isSwapTerminal(record)) return record;
    if (record.phase === SwapPhase.REVIEWED) {
      return this.running.has(id)
        ? record
        : this.patch(record, {
            phase: SwapPhase.FAILED,
            diagnostic: "Swap confirmation was interrupted before signing",
          });
    }
    const client = await this.deps.connect(record.quote.deployment);
    const processing = record.phase === SwapPhase.PROCESSING_UNKNOWN;
    if (record.phase === SwapPhase.ENQUEUE_UNKNOWN || processing) {
      const tx = processing ? record.processing.at(-1)! : record.enqueue!;
      const receipt = await client.getTransactionReceipt({
        transactionHash: hashFromBase58(tx.hash),
      });
      if (receipt) {
        if (toBase58(receipt.transactionHash) !== tx.hash)
          throw new Error("Swap receipt hash mismatch");
        const outcome = receiptOutcome(receipt);
        const success = outcome === ThruputOutcome.CONFIRMED;
        await this.saveObservation(record, tx.hash, {
          outcome,
          blockHeight: receipt.blockHeight.toString(),
          execution: encodeEvidence(receipt.execution),
        });
        if (outcome === ThruputOutcome.UNKNOWN) return this.record(id);
        record = await this.patch(
          record,
          processing
            ? {
                phase: SwapPhase.QUEUED,
                diagnostic: success
                  ? undefined
                  : "Queue processing failed. Review processing to retry.",
              }
            : success
              ? {
                  phase: SwapPhase.QUEUED,
                  requestId: this.deps.queuedId(
                    receipt,
                    record.quote.deployment,
                  ),
                  receiptHeight: receipt.blockHeight.toString(),
                  diagnostic: undefined,
                }
              : {
                  phase: SwapPhase.FAILED,
                  diagnostic: "Swap submission failed",
                },
        );
      } else {
        const status = await client.getTransactionStatus({
          transactionHash: hashFromBase58(tx.hash),
        });
        if ("status" in status && status.status === "committed") {
          await this.saveObservation(record, tx.hash, {
            blockHeight: status.blockHeight.toString(),
          });
          record = await this.record(id);
        }
      }
    }
    if (record.requestId && !isSwapTerminal(record)) {
      const update = await this.deps.execution(client, record);
      if (Object.keys(update).length) record = await this.patch(record, update);
    }
    return record;
  }

  async dismiss(account: string, id: string) {
    await this.store.update((next) => {
      const record = next.swaps?.find((item) => item.id === id);
      if (
        !record ||
        record.quote.account !== account ||
        this.running.has(id) ||
        !isSwapTerminal(record)
      )
        throw new Error("Only completed swap records can be removed");
      next.swaps = next.swaps!.filter((item) => item.id !== id);
    });
  }
}
