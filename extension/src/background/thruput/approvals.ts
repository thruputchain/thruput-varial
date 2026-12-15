import browser from "webextension-polyfill";
import { fixedFromBase58 } from "@thruputchain/client";
import {
  verifySignOperationResult,
  WalletProviderError,
} from "@thruputchain/client/provider";

import { ROUTES } from "popup/constants/routes";
import {
  describeThruputAmounts,
  inspectThruputTransaction,
} from "thruput/transactions";
import { toProviderAccount } from "thruput/accounts";
import type { ThruputApproval, ThruputPendingReview } from "thruput/types";

import {
  type ApprovalRequest,
  type OperationRequest,
  approvalScope,
  ownOrigin,
  type SigningRequest,
  store,
} from "./context";
import { connectThruput } from "./network";
import { describeThruputOperation, readChainTip } from "./operations";
import { requireLiveThruputDocument, type ThruputSender } from "./policy";
import {
  type Pending,
  type Snapshot,
  accountFor,
  assertCurrent,
  assertGrant,
  cancel,
  currentEpoch,
  eligible,
  grants,
  pending,
  persistPermissions,
  publish,
  sessionFor,
  snapshot,
} from "./session";
import { trackedThruputTokens } from "./tokens";
import { signThruputOperation, signThruputTransaction } from "./vault";

const APPROVAL_TIMEOUT_MS = 115_000;
const MAX_PENDING_APPROVALS = 8;
const MAX_STORED_APPROVALS = 16;
const MAX_STORED_APPROVAL_BYTES = 6 * 1024 * 1024;

/**
 * Checks that an approval can still have effect: the session has not changed,
 * the requesting page is still the same document, and the approval is still
 * pending. Call it again after each step that waits.
 */
const guard = async (item: Pending) => {
  const value = await assertCurrent(item.epoch);
  if (item.origin !== ownOrigin())
    await requireLiveThruputDocument(item.sender);
  if (!pending.has(item.id))
    throw new WalletProviderError(4001, "Approval expired");
  return value;
};

const openApprovalWindow = async (item: Pending, value: Snapshot) => {
  const client = await connectThruput(value.data);
  await guard(item);
  // Type the operation from the chain before the user sees it.
  if (item.request.method === "signOperation") {
    item.operation = await describeThruputOperation(
      client,
      item.request.params,
      value,
    );
    await guard(item);
  }
  const popup = await browser.windows.create({
    url: browser.runtime.getURL(
      `index.html#${ROUTES.thruput}?approval=${item.id}`,
    ),
    type: "popup",
    width: 460,
    height: 720,
  });
  if (!popup?.id) throw new Error("Could not open wallet approval");
  if (!pending.has(item.id)) {
    await browser.windows.remove(popup.id);
    return;
  }
  item.window = popup.id;
  item.tab = popup.tabs?.[0]?.id;
  if (item.tab === undefined)
    item.tab = (await browser.tabs.query({ windowId: popup.id }))[0]?.id;
  if (item.tab === undefined)
    throw new Error("Could not identify wallet approval");
};

/**
 * Queues a connect, sign or operation request and opens a window for the user.
 * `assertOpen` throws if the requesting page canceled the request.
 */
export const queueApproval = async (
  request: ApprovalRequest,
  requestId: string,
  origin: string,
  sender: ThruputSender,
  assertOpen: () => void = () => {},
) => {
  const value = await snapshot();
  assertOpen();
  if (!value.vault.accounts.length && request.method !== "connect")
    throw new WalletProviderError(4100, "Unlock a software account first");
  if (
    pending.size >= MAX_PENDING_APPROVALS ||
    [...pending.values()].some((item) => item.origin === origin)
  ) {
    throw new WalletProviderError(
      -32002,
      "A wallet approval is already pending",
    );
  }
  if (request.method === "signTransaction") {
    assertGrant(origin, request.params.account, value);
    if (request.params.networkHash !== value.data.networkHash)
      throw new WalletProviderError(4901, "Wrong Thruput network");
    inspectThruputTransaction(
      request.params.transaction,
      accountFor(value, request.params.account),
    );
    eligible.delete(approvalScope({ origin, ...request.params }));
  }
  if (request.method === "signOperation") {
    assertGrant(origin, request.params.account, value);
    if (request.params.networkHash !== value.data.networkHash)
      throw new WalletProviderError(4901, "Wrong Thruput network");
  }
  return new Promise<unknown>((resolve, reject) => {
    const item: Pending = {
      id: crypto.randomUUID(),
      requestId,
      origin,
      sender,
      request,
      epoch: value.epoch,
      resolve,
      reject,
      timer: setTimeout(
        () => cancel(item, "Wallet approval timed out"),
        APPROVAL_TIMEOUT_MS,
      ),
    };
    pending.set(item.id, item);
    // Only a provider error's message goes to the site: another error's
    // message can name the node's URL.
    openApprovalWindow(item, value).catch((error: unknown) =>
      error instanceof WalletProviderError
        ? cancel(item, error.message.slice(0, 1024), error.code)
        : cancel(item, "Could not prepare wallet approval", 4900),
    );
  });
};

/** The approval shown in the window that `sender` is. */
export const approvalFor = (id: string, sender: ThruputSender) => {
  const item = pending.get(id);
  if (!item || item.tab === undefined || item.tab !== sender.tab?.id) {
    throw new WalletProviderError(4100, "Approval is unavailable");
  }
  return item;
};

export const reviewApproval = async (
  id: string,
  sender: ThruputSender,
): Promise<ThruputPendingReview> => {
  const item = approvalFor(id, sender);
  const value = await guard(item);
  return {
    id,
    origin: item.origin,
    networkHash: value.data.networkHash,
    accounts: value.vault.accounts,
    ...(item.request.method === "signTransaction"
      ? {
          account: item.request.params.account,
          transaction: describeThruputAmounts(
            inspectThruputTransaction(
              item.request.params.transaction,
              accountFor(value, item.request.params.account),
            ).review,
            trackedThruputTokens(value.data),
          ),
        }
      : {}),
    ...(item.request.method === "signOperation"
      ? {
          account: item.request.params.account,
          // The window opens only after the wallet types the operation.
          operation: item.operation!.review,
        }
      : {}),
  };
};

const grantConnection = async (
  item: Pending,
  value: Snapshot,
  selected: string[],
) => {
  if (!selected.length || selected.length > 32)
    throw new WalletProviderError(-32602, "Select an account");
  selected.forEach((address) => accountFor(value, address));
  item.granting = true;
  grants.set(item.origin, [...new Set(selected)]);
  await persistPermissions();
  await publish();
  if (!pending.has(item.id) || currentEpoch() !== item.epoch) {
    grants.delete(item.origin);
    await persistPermissions();
    await publish();
    throw new WalletProviderError(4001, "Connection canceled");
  }
  item.resolve(sessionFor(item.origin, value));
};

/**
 * Signs a transaction that the user approved, saves the signed bytes, and
 * makes them eligible for one submission by `origin`. `check` throws when the
 * approval can no longer have effect; `isLive` says the same without waiting,
 * inside the storage update.
 */
export const signApprovedTransaction = async (
  origin: string,
  params: SigningRequest["params"],
  value: Snapshot,
  check: () => Promise<unknown>,
  isLive: () => boolean,
) => {
  assertGrant(origin, params.account, value);
  const { transaction } = inspectThruputTransaction(
    params.transaction,
    accountFor(value, params.account),
  );
  const client = await connectThruput(value.data);
  await check();
  if (
    transaction.uniquifier.block_expiry_height <=
    (await client.getChainTip({})).blockHeight
  ) {
    throw new WalletProviderError(-32602, "Transaction has expired");
  }
  const signed = await signThruputTransaction(
    transaction,
    params.account,
    fixedFromBase58(value.data.networkHash, 32),
    value.vault.sessionKey,
  );
  await check();
  const approval: ThruputApproval = {
    origin,
    account: params.account,
    networkHash: params.networkHash,
    ...signed,
  };
  await store.update((next) => {
    if (!isLive()) throw new WalletProviderError(4001, "Approval expired");
    next.approvals = next.approvals.filter(
      (existing) => approvalScope(existing) !== approvalScope(approval),
    );
    next.approvals.push(approval);
    if (
      next.approvals.length > MAX_STORED_APPROVALS ||
      new TextEncoder().encode(JSON.stringify(next.approvals)).length >
        MAX_STORED_APPROVAL_BYTES
    ) {
      throw new WalletProviderError(-32002, "Wallet approval capacity reached");
    }
  });
  await check();
  assertGrant(origin, params.account, await snapshot());
  eligible.set(approvalScope(approval), signed.hash);
  return signed;
};

const signApproved = async (
  item: Pending & { request: { method: "signTransaction" } },
  value: Snapshot,
) => {
  item.resolve(
    await signApprovedTransaction(
      item.origin,
      item.request.params,
      value,
      () => guard(item),
      () => pending.has(item.id) && currentEpoch() === item.epoch,
    ),
  );
};

/**
 * Signs an operation that the user approved, and returns the signature to the
 * site. The wallet keeps no approval: the site submits the operation in its
 * own transaction, and the verifying contract accepts it once.
 */
const signApprovedOperation = async (
  item: Pending & { request: OperationRequest },
  value: Snapshot,
) => {
  const { params } = item.request;
  const { operation } = item;
  if (!operation)
    throw new WalletProviderError(4100, "Approval is unavailable");
  assertGrant(item.origin, params.account, value);
  const account = toProviderAccount(accountFor(value, params.account));
  // The user can take a while: the operation can expire meanwhile. Then the
  // request ends, so the site does not wait for the timeout.
  const client = await connectThruput(value.data);
  await guard(item);
  const tip = await readChainTip(client);
  await guard(item);
  if (BigInt(params.blockExpiryHeight) <= tip) {
    cancel(item, "The operation has expired", -32602);
    throw new WalletProviderError(-32602, "The operation has expired");
  }
  const result = await signThruputOperation(
    operation.preimage,
    params.account,
    value.vault.sessionKey,
  );
  await guard(item);
  assertGrant(item.origin, params.account, await snapshot());
  item.resolve(
    await verifySignOperationResult(result, operation.preimage, account),
  );
};

/** Applies the user's decision for an approval. */
export const decide = async (
  id: string,
  accepted: boolean,
  selected: string[],
  sender: ThruputSender,
) => {
  const item = approvalFor(id, sender);
  if (!accepted) {
    cancel(item, "The user rejected this request");
    return null;
  }
  if (item.processing)
    throw new WalletProviderError(-32002, "Approval is already processing");
  item.processing = true;
  try {
    const value = await guard(item);
    if (item.request.method === "connect") {
      await connectThruput(value.data);
      await guard(item);
      await grantConnection(item, value, selected);
    } else if (item.request.method === "signOperation") {
      await signApprovedOperation(
        item as Pending & { request: OperationRequest },
        value,
      );
    } else {
      await signApproved(
        item as Pending & { request: { method: "signTransaction" } },
        value,
      );
    }
    pending.delete(id);
    clearTimeout(item.timer);
    if (item.window !== undefined)
      void browser.windows.remove(item.window).catch(() => {});
    return null;
  } finally {
    item.processing = false;
  }
};
