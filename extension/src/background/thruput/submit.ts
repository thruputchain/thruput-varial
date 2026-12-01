import {
  WalletProviderError,
  type ProviderRequest,
} from "@thruputchain/client/provider";

import { ThruputOutcome, type ThruputOutgoing } from "thruput/types";

import { approvalScope, isUnresolved, ownOrigin, store } from "./context";
import { connectThruput } from "./network";
import { submitThruputTransaction } from "./outcome";
import { requireLiveThruputDocument, type ThruputSender } from "./policy";
import {
  assertCurrent,
  assertGrant,
  currentEpoch,
  eligible,
  snapshot,
} from "./session";

type SubmitParams = Extract<
  ProviderRequest,
  { method: "submitTransaction" }
>["params"];

const MAX_OUTGOING_RECORDS = 128;

/**
 * Makes room for a new record. A resolved record has a final outcome, and the
 * chain history still shows it, so the oldest resolved records go first.
 * Unresolved records are never removed: they are the only evidence to check.
 */
export const pruneResolvedRecords = (records: ThruputOutgoing[]) => {
  const excess = records.length - (MAX_OUTGOING_RECORDS - 1);
  if (excess <= 0) return records;
  const removable = new Set(
    records
      .filter((record) => !isUnresolved(record))
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, excess),
  );
  return records.filter((record) => !removable.has(record));
};

/**
 * Submits signed bytes that the user approved, once. The outgoing record is
 * saved before the broadcast, so the result can be recovered after a crash.
 */
export const submit = async (
  params: SubmitParams,
  origin: string,
  sender: ThruputSender,
) => {
  const isPage = origin !== ownOrigin();
  const value = await snapshot();
  assertGrant(origin, params.account, value);
  if (params.networkHash !== value.data.networkHash)
    throw new WalletProviderError(4901, "Wrong Thruput network");
  const scope = approvalScope({ origin, ...params });
  const approved = value.data.approvals.find(
    (approval) =>
      approvalScope(approval) === scope &&
      approval.hash === eligible.get(scope) &&
      approval.signedTransaction === params.signedTransaction,
  );
  if (!approved)
    throw new WalletProviderError(4100, "These signed bytes are not approved");
  const client = await connectThruput(value.data);
  await assertCurrent(value.epoch);
  if (isPage) await requireLiveThruputDocument(sender);

  // Use the approval and save the outgoing record in one atomic update.
  await store.update((next) => {
    if (currentEpoch() !== value.epoch || eligible.get(scope) !== approved.hash)
      throw new WalletProviderError(4100, "Approval expired");
    assertGrant(origin, params.account, value);
    const index = next.approvals.findIndex(
      (approval) =>
        approvalScope(approval) === scope &&
        approval.signedTransaction === params.signedTransaction,
    );
    if (index === -1)
      throw new WalletProviderError(4100, "Approval already consumed");
    next.approvals.splice(index, 1);
    next.outgoing = pruneResolvedRecords(next.outgoing);
    if (next.outgoing.length >= MAX_OUTGOING_RECORDS)
      throw new WalletProviderError(
        -32002,
        "Review old transaction records before sending",
      );
    if (
      !next.outgoing.some(
        (record) =>
          record.hash === approved.hash &&
          record.networkHash === params.networkHash,
      )
    ) {
      next.outgoing.push({
        network: value.data.network,
        networkHash: params.networkHash,
        account: params.account,
        hash: approved.hash,
        signedTransaction: approved.signedTransaction,
        createdAt: Date.now(),
        outcome: ThruputOutcome.UNKNOWN,
      });
    }
  });
  eligible.delete(scope);

  await assertCurrent(value.epoch);
  assertGrant(origin, params.account, await snapshot());
  if (isPage) await requireLiveThruputDocument(sender);
  if (currentEpoch() !== value.epoch)
    throw new WalletProviderError(4100, "Wallet session changed");
  // Revoke does not change the epoch. Check the grant after the last await.
  assertGrant(origin, params.account, value);
  try {
    await submitThruputTransaction(client, store, approved);
    return { hash: approved.hash };
  } catch {
    throw new WalletProviderError(
      4900,
      `Submission outcome unknown. Check transaction ${approved.hash} on its original network.`,
    );
  }
};
