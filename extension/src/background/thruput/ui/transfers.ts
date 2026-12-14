import { hashFromBase58 } from "@thruputchain/client";
import {
  parseProviderRequest,
  parseWalletIdentifier,
  parseWalletNetworkHash,
  WalletProviderError,
} from "@thruputchain/client/provider";

import {
  describeThruputAmounts,
  inspectThruputTransaction,
} from "thruput/transactions";
import { ThruputOutcome } from "thruput/types";

import { signApprovedTransaction } from "../approvals";
import {
  approvalScope,
  isUnresolved,
  ownOrigin,
  type SigningRequest,
  store,
} from "../context";
import {
  describeThruputHistory,
  loadThruputHistory,
  parseHistoryCursors,
} from "../history";
import { connectThruput } from "../network";
import {
  encodeEvidence,
  observationBlockHeight,
  receiptOutcome,
  saveThruputObservation,
} from "../outcome";
import { requestText } from "../policy";
import { prepareThruputTransfer } from "../portfolio";
import { assertCurrent, currentEpoch, eligible, prepared } from "../session";
import { submit } from "../submit";
import type { AccountRequest, SessionRequest } from "./types";

const MIN_HISTORY_TOKEN_CURSORS = 65;
/** As long as an approval window waits for the user. */
const PREPARED_TRANSFER_TTL_MS = 115_000;
const MAX_PREPARED_TRANSFERS = 8;

/** Checks the original transaction and saves what the network reports. */
export const observe = async ({ message, value }: SessionRequest) => {
  const hash = parseWalletIdentifier(message.hash);
  const networkHash = parseWalletNetworkHash(message.networkHash);
  const record = value.data.outgoing.find(
    (item) => item.hash === hash && item.networkHash === networkHash,
  );
  if (!record) throw new WalletProviderError(-32602, "Unknown transaction");
  const client = await connectThruput({
    ...record,
    customNetworks: value.data.customNetworks,
  });
  let committed = record.blockHeight !== undefined;
  const receipt = await client
    .getTransactionReceipt({ transactionHash: hashFromBase58(hash) })
    .catch(async (error: unknown) => {
      const blockHeight = observationBlockHeight(error);
      if (blockHeight !== undefined)
        await saveThruputObservation(store, networkHash, hash, {
          blockHeight,
        });
      throw error;
    });
  if (!receipt) {
    const status = await client.getTransactionStatus({
      transactionHash: hashFromBase58(hash),
    });
    if ("status" in status && status.status === "committed") {
      committed = true;
      await saveThruputObservation(store, networkHash, hash, {
        blockHeight: status.blockHeight.toString(),
      });
    }
    return { committed };
  }
  const outcome = receiptOutcome(receipt);
  await saveThruputObservation(store, networkHash, hash, {
    outcome,
    blockHeight: receipt.blockHeight.toString(),
    execution: encodeEvidence(receipt.execution),
  });
  return {
    committed: true,
    success:
      outcome === ThruputOutcome.UNKNOWN
        ? undefined
        : outcome === ThruputOutcome.CONFIRMED,
  };
};

/** Removes a recovery record after the user accepts the risk. */
export const acknowledge = async ({ message }: SessionRequest) => {
  if (message.confirmRisk !== true)
    throw new WalletProviderError(-32602, "Explicit acknowledgement required");
  const hash = parseWalletIdentifier(message.hash);
  const networkHash = parseWalletNetworkHash(message.networkHash);
  await store.update((next) => {
    next.outgoing = next.outgoing.filter(
      (record) => record.hash !== hash || record.networkHash !== networkHash,
    );
  });
  return null;
};

export const prepareTransfer = async ({
  message,
  value,
  account,
  client,
  tokens,
}: AccountRequest) => {
  const { data } = value;
  if (
    data.outgoing.some(
      (record) =>
        record.account === account.address &&
        record.networkHash === data.networkHash &&
        isUnresolved(record),
    )
  )
    throw new WalletProviderError(
      -32002,
      "Observe the unresolved transfer before sending again",
    );
  const address = parseWalletIdentifier(message.token);
  const token = tokens.find((item) => item.address === address);
  if (!token) throw new WalletProviderError(-32602, "Add the token first");
  const transaction = await prepareThruputTransfer(
    client,
    account,
    token,
    parseWalletIdentifier(message.recipient),
    requestText(message.amount, 100),
  );
  // The review shows amounts in the token's units, as approvals do.
  const review = describeThruputAmounts(
    inspectThruputTransaction(transaction, account).review,
    tokens,
  );
  await assertCurrent(value.epoch);
  // Keep the bytes here. Send signs only a transfer prepared in this session.
  for (const [id, item] of prepared)
    if (item.expiresAt <= Date.now()) prepared.delete(id);
  while (prepared.size >= MAX_PREPARED_TRANSFERS)
    prepared.delete(prepared.keys().next().value!);
  const id = crypto.randomUUID();
  prepared.set(id, {
    account: account.address,
    networkHash: data.networkHash,
    transaction,
    epoch: value.epoch,
    expiresAt: Date.now() + PREPARED_TRANSFER_TTL_MS,
  });
  return { id, networkHash: data.networkHash, review };
};

/**
 * Sends a transfer that the wallet prepared, after the user confirmed its
 * review in the Send screen. The request names the prepared transfer, so the
 * wallet signs only the bytes it built and showed, and only once. Signing and
 * submission use the same checks as an approved request from an app.
 */
export const send = async ({
  message,
  sender,
  account,
  value,
}: AccountRequest) => {
  const id = requestText(message.id, 64);
  const item = prepared.get(id);
  // One confirmation, one signature: the ID cannot be used again.
  prepared.delete(id);
  if (!item || item.account !== account.address || item.expiresAt <= Date.now())
    throw new WalletProviderError(4100, "Review the transfer again");
  await assertCurrent(item.epoch);
  if (item.networkHash !== value.data.networkHash)
    throw new WalletProviderError(4901, "Wrong Thruput network");
  const request = parseProviderRequest({
    method: "signTransaction",
    params: {
      account: account.address,
      networkHash: item.networkHash,
      transaction: item.transaction,
    },
  }) as SigningRequest;
  const origin = ownOrigin();
  // As for a new request from an app: an older signature cannot be submitted.
  eligible.delete(approvalScope({ origin, ...request.params }));
  const signed = await signApprovedTransaction(
    origin,
    request.params,
    value,
    () => assertCurrent(item.epoch),
    () => currentEpoch() === item.epoch,
  );
  return submit(
    {
      account: account.address,
      networkHash: request.params.networkHash,
      signedTransaction: signed.signedTransaction,
    },
    origin,
    sender,
  );
};

export const history = async ({
  message,
  value,
  account,
  client,
  tokens,
}: AccountRequest) => {
  if (message.networkHash !== value.data.networkHash)
    throw new WalletProviderError(4901, "History network changed");
  const result = await loadThruputHistory(
    client,
    account.address,
    tokens,
    parseHistoryCursors(
      message.cursors,
      Math.max(MIN_HISTORY_TOKEN_CURSORS, tokens.length),
    ),
  );
  result.rows = await describeThruputHistory(
    client,
    account,
    tokens,
    value.data.networkHash,
    result.rows,
  );
  await assertCurrent(value.epoch);
  return result;
};
