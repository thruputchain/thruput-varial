import {
  parseProviderRequest,
  WalletProviderError,
} from "@thruputchain/client/provider";

import { EXTERNAL_SERVICE_TYPES } from "@shared/constants/services";

import { queueApproval } from "./approvals";
import { store } from "./context";
import {
  requestText,
  requireThruputOrigin,
  type ThruputSender,
} from "./policy";
import {
  assertGrant,
  cancel,
  documents,
  eligible,
  grants,
  pending,
  persistPermissions,
  publish,
  publishedSessions,
  sessionFor,
  snapshot,
} from "./session";
import { submit } from "./submit";

const MAX_ACTIVE_REQUESTS = 64;
const MAX_DOCUMENTS = 256;
const ATOMIC_BATCH_MAX_CALLS = 16;

let activeRequests = 0;
/** Requests from pages that have not finished, by document and request ID. */
const incoming = new Map<string, { origin: string; isCanceled: boolean }>();
const incomingKey = (sender: ThruputSender, id: string) =>
  JSON.stringify([sender.documentId, id]);

const assertRequestOpen = (sender: ThruputSender, id: string) => {
  if (incoming.get(incomingKey(sender, id))?.isCanceled)
    throw new WalletProviderError(4001, "Wallet request canceled");
};

/** Disconnects a site and ends its requests, approvals and signatures. */
export const revoke = async (origin: string) => {
  for (const request of incoming.values())
    if (request.origin === origin) request.isCanceled = true;
  grants.delete(origin);
  await persistPermissions();
  for (const item of pending.values()) if (item.origin === origin) cancel(item);
  for (const scope of eligible.keys())
    if (JSON.parse(scope)[0] === origin) eligible.delete(scope);
  const delivered = publish();
  await store.update((next) => {
    next.approvals = next.approvals.filter(
      (approval) => approval.origin !== origin,
    );
  });
  await delivered;
};

const handleRequest = async (
  raw: unknown,
  requestId: string,
  sender: ThruputSender,
) => {
  const origin = requireThruputOrigin(sender);
  const request = parseProviderRequest(raw);
  const value = await snapshot();
  assertRequestOpen(sender, requestId);
  if (documents.size >= MAX_DOCUMENTS && !documents.has(sender.documentId!)) {
    throw new WalletProviderError(-32002, "Too many connected documents");
  }
  documents.set(sender.documentId!, sender);
  if (!publishedSessions.has(sender.documentId!))
    publishedSessions.set(
      sender.documentId!,
      JSON.stringify(sessionFor(origin, value)),
    );
  switch (request.method) {
    case "getSession":
      return sessionFor(origin, value);
    case "disconnect":
      await revoke(origin);
      return null;
    case "getCapabilities":
      assertGrant(origin, request.params.account, value);
      if (request.params.networkHash !== value.data.networkHash)
        throw new WalletProviderError(4901, "Wrong Thruput network");
      return {
        ...request.params,
        atomicBatch: { maxCalls: ATOMIC_BATCH_MAX_CALLS },
      };
    case "connect":
    case "signTransaction":
    case "signOperation":
      return queueApproval(request, requestId, origin, sender, () =>
        assertRequestOpen(sender, requestId),
      );
    case "submitTransaction":
      return submit(request.params, origin, sender);
    default:
      throw new WalletProviderError(4200, "Unsupported wallet method");
  }
};

/** Handles a provider request or a cancel from a web page. */
export const handleThruputProviderMessage = async (
  message: Record<string, unknown>,
  sender: ThruputSender,
) => {
  const isRequest = message.type === EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER;
  if (isRequest && activeRequests >= MAX_ACTIVE_REQUESTS)
    throw new WalletProviderError(-32002, "Too many wallet requests");
  const origin = requireThruputOrigin(sender);
  const id = requestText(message.id, 36);
  if (!/^[a-f0-9-]{36}$/.test(id))
    throw new WalletProviderError(-32602, "Invalid request ID");
  const key = incomingKey(sender, id);

  if (message.type === EXTERNAL_SERVICE_TYPES.THRUPUT_CANCEL) {
    const request = incoming.get(key);
    if (request) request.isCanceled = true;
    for (const item of pending.values())
      if (
        item.origin === origin &&
        item.requestId === id &&
        item.sender.documentId === sender.documentId
      )
        cancel(item);
    return null;
  }

  if (incoming.has(key))
    throw new WalletProviderError(-32002, "Duplicate wallet request");
  activeRequests++;
  incoming.set(key, { origin, isCanceled: false });
  try {
    return await handleRequest(message.request, id, sender);
  } finally {
    activeRequests--;
    incoming.delete(key);
  }
};
