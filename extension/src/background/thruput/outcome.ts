import {
  NativeRpcError,
  TransactionReceiptObservationError,
  fromHex0x,
  toBase58,
  type CoreThruputClient,
  type TransactionReceipt,
} from "@thruputchain/client";
import { assertTransactionAdmission } from "@thruputchain/client/wallet";
import { ThruputOutcome, type ThruputOutgoing } from "thruput/types";
import type { ThruputStore } from "./storage";

export const receiptOutcome = (receipt: TransactionReceipt): ThruputOutcome => {
  if (!("result" in receipt.execution)) return ThruputOutcome.UNKNOWN;
  return receipt.execution.result === "return"
    ? ThruputOutcome.CONFIRMED
    : ThruputOutcome.FAILED;
};

// Preserve native evidence in extension storage, including unfamiliar variants.
export const encodeEvidence = (value: unknown): string =>
  JSON.stringify(value, (_, entry: unknown) =>
    typeof entry === "bigint"
      ? entry.toString()
      : entry instanceof Uint8Array
        ? Array.from(entry)
        : entry,
  );

export const observationBlockHeight = (error: unknown): string | undefined => {
  if (error instanceof TransactionReceiptObservationError)
    return error.knownCommitment?.blockHeight.toString();
  if (
    error instanceof NativeRpcError &&
    error.decoded.classification === "known"
  ) {
    const data = error.decoded.data;
    if ("observation" in data) return data.observation?.blockHeight.toString();
  }
  return undefined;
};

/** Activity and swap recovery must retain the same commitment evidence. */
export const saveThruputObservation = (
  store: ThruputStore,
  networkHash: string,
  hash: string,
  observation: Pick<ThruputOutgoing, "blockHeight" | "execution"> & {
    outcome?: ThruputOutcome;
  },
) =>
  store.update((next) => {
    const outgoing = next.outgoing.find(
      (item) => item.hash === hash && item.networkHash === networkHash,
    );
    if (outgoing) Object.assign(outgoing, observation);
    for (const swap of next.swaps ?? []) {
      if (swap.quote.deployment.networkHash !== networkHash) continue;
      for (const tx of [swap.enqueue, ...swap.processing]) {
        if (tx?.hash !== hash) continue;
        if (observation.blockHeight !== undefined)
          tx.blockHeight = observation.blockHeight;
        if (observation.execution !== undefined)
          tx.execution = observation.execution;
      }
    }
  });

/** Call only after the outgoing signed evidence has been saved. */
export const submitThruputTransaction = async (
  client: CoreThruputClient,
  store: ThruputStore,
  evidence: Pick<ThruputOutgoing, "hash" | "networkHash" | "signedTransaction">,
) => {
  const save = (admission: string, accepted = false) =>
    store.update((next) => {
      const record = next.outgoing.find(
        (r) =>
          r.hash === evidence.hash && r.networkHash === evidence.networkHash,
      );
      if (record) {
        record.admission = admission;
        if (accepted) record.outcome = ThruputOutcome.SUBMITTED;
      }
    });
  try {
    const result = await client.sendTransaction({
      signedTransaction: fromHex0x(evidence.signedTransaction),
    });
    if (toBase58(result.transactionHash) !== evidence.hash)
      throw new Error("Transaction hash mismatch");
    await save(encodeEvidence(result), result.admission === "accepted");
    assertTransactionAdmission(result);
  } catch (error) {
    if (error instanceof NativeRpcError) await save(encodeEvidence(error.raw));
    throw error;
  }
};
