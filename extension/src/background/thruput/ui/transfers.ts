import { hashFromBase58 } from "@thruputchain/client";
import {
  parseProviderRequest,
  parseWalletIdentifier,
  parseWalletNetworkHash,
  WalletProviderError,
} from "@thruputchain/client/provider";

import { inspectThruputTransaction } from "thruput/transactions";
import { ThruputOutcome } from "thruput/types";

import { queueApproval } from "../approvals";
import {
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
import { assertCurrent } from "../session";
import { submit } from "../submit";
import type { AccountRequest, SessionRequest } from "./types";

const MIN_HISTORY_TOKEN_CURSORS = 65;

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
  await assertCurrent(value.epoch);
  return {
    transaction,
    networkHash: data.networkHash,
    review: inspectThruputTransaction(transaction, account).review,
  };
};

/**
 * Sends a transfer that the wallet prepared. It uses the same approval window
 * and single-use submission as a request from an app.
 */
export const send = async ({ message, sender, account }: AccountRequest) => {
  const request = parseProviderRequest({
    method: "signTransaction",
    params: {
      account: account.address,
      networkHash: message.networkHash,
      transaction: message.transaction,
    },
  }) as SigningRequest;
  const signed = (await queueApproval(
    request,
    crypto.randomUUID(),
    ownOrigin(),
    sender,
  )) as { signedTransaction: string; hash: string };
  return submit(
    {
      account: account.address,
      networkHash: request.params.networkHash,
      signedTransaction: signed.signedTransaction,
    },
    ownOrigin(),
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
