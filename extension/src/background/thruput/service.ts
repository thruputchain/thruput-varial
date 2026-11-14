import browser from "webextension-polyfill";
import {
  hashFromBase58,
  fixedFromBase58,
  toBase58,
  toHex0x,
} from "@thruputchain/client";
import {
  parseProviderRequest,
  parseWalletIdentifier,
  parseWalletNetworkHash,
  WalletProviderError,
  type ProviderRequest,
  type WalletSession,
  type WalletProviderErrorCode,
} from "@thruputchain/client/provider";
import {
  encodeEvidence,
  receiptOutcome,
  submitThruputTransaction,
  observationBlockHeight,
  saveThruputObservation,
} from "./outcome";
import { fundThruputAccount } from "./funding";

import {
  SERVICE_TYPES,
  EXTERNAL_SERVICE_TYPES,
} from "@shared/constants/services";
import { ROUTES } from "popup/constants/routes";
import { toProviderAccount } from "thruput/accounts";
import {
  IS_LOCALNET_AVAILABLE,
  THRUPUT_NETWORKS,
  ThruputNetwork,
} from "thruput/networks";
import {
  inspectThruputTransaction,
  describeThruputAmounts,
} from "thruput/transactions";
import {
  ThruputUiAction,
  ThruputOutcome,
  type ThruputPendingReview,
  type ThruputApproval,
  type ThruputOutgoing,
  type ThruputState,
} from "thruput/types";
import { getThruputVault, signThruputTransaction } from "./vault";
import { importThruputAccount } from "./importAccount";
import { ThruputSwaps } from "./swaps";
import { refreshThruputTokens, trackedThruputTokens } from "./tokens";
import { loadThruputHistory, parseHistoryCursors } from "./history";
import { connectThruput, simulateThruput } from "./network";
import { THRUPUT_STORAGE_KEY, ThruputStore } from "./storage";
import {
  requestRecord,
  requestText,
  requireLiveThruputDocument,
  requireThruputOrigin,
  requireThruputUi,
  type ThruputSender,
} from "./policy";
import {
  loadThruputPortfolio,
  loadThruputToken,
  prepareThruputTransfer,
} from "./portfolio";

type SigningRequest = Extract<ProviderRequest, { method: "signTransaction" }>;
type ApprovalRequest =
  | SigningRequest
  | Extract<ProviderRequest, { method: "connect" }>;
interface Pending {
  id: string;
  requestId: string;
  origin: string;
  sender: ThruputSender;
  request: ApprovalRequest;
  epoch: number;
  tab?: number;
  window?: number;
  processing?: boolean;
  granting?: boolean;
  timer: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

const store = new ThruputStore({
  read: async () =>
    (await browser.storage.local.get(THRUPUT_STORAGE_KEY))[THRUPUT_STORAGE_KEY],
  write: async (value) =>
    browser.storage.local.set({ [THRUPUT_STORAGE_KEY]: value }),
});
const ownOrigin = () => browser.runtime.getURL("");
const swaps = new ThruputSwaps(store);
const approvalScope = (
  a: Pick<ThruputApproval, "origin" | "account" | "networkHash">,
) => JSON.stringify([a.origin, a.account, a.networkHash]);
const unresolved = (record: ThruputOutgoing) =>
  record.outcome === ThruputOutcome.UNKNOWN ||
  record.outcome === ThruputOutcome.SUBMITTED;

// Browser-session permissions survive idle worker suspension, but not a new vault session.
const PERMISSIONS_KEY = "thruputPermissions";
let savedPermissions:
  | { marker: string; grants: [string, string[]][] }
  | undefined;
let permissionMarker = "";
let permissionWrite = Promise.resolve();
const grants = new Map<string, string[]>();
const persistPermissions = () => {
  const value = {
    marker: permissionMarker,
    grants: [...grants].map(([origin, accounts]) => [origin, [...accounts]]),
  };
  permissionWrite = permissionWrite
    .catch(() => {})
    .then(async () => {
      await browser.storage.session.set({ [PERMISSIONS_KEY]: value });
    });
  return permissionWrite;
};
const eligible = new Map<string, string>();
const pending = new Map<string, Pending>();
const documents = new Map<string, ThruputSender>();
const publishedSessions = new Map<string, string>();
let epoch = 0;
let sessionMarker = "";
let previousSessionKey = "";
let previousNetwork = "";
let ready: Promise<void> | undefined;
let publication = Promise.resolve();
let retirement: Promise<unknown> = Promise.resolve();
let activeExternalRequests = 0;
const incomingRequests = new Map<
  string,
  { origin: string; canceled: boolean }
>();
const incomingKey = (sender: ThruputSender, id: string) =>
  JSON.stringify([sender.documentId, id]);
const assertRequestOpen = (sender: ThruputSender, id: string) => {
  if (incomingRequests.get(incomingKey(sender, id))?.canceled)
    throw new WalletProviderError(4001, "Wallet request canceled");
};

const initialize = () => {
  if (!ready)
    ready = (async () => {
      for (const area of [browser.storage.local, browser.storage.session]) {
        const trusted = area as typeof area & {
          setAccessLevel?: (options: { accessLevel: string }) => Promise<void>;
        };
        await trusted?.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
      }
      await store.update((next) => {
        next.approvals = [];
      });
      const saved = (await browser.storage.session.get(PERMISSIONS_KEY))[
        PERMISSIONS_KEY
      ];
      if (
        saved &&
        typeof saved === "object" &&
        "marker" in saved &&
        typeof saved.marker === "string" &&
        "grants" in saved &&
        Array.isArray(saved.grants) &&
        saved.grants.every(
          (entry) =>
            Array.isArray(entry) &&
            entry.length === 2 &&
            typeof entry[0] === "string" &&
            Array.isArray(entry[1]) &&
            entry[1].every((address: unknown) => typeof address === "string"),
        )
      ) {
        savedPermissions = { marker: saved.marker, grants: saved.grants };
      }
    })();
  return ready;
};

const cancel = (
  item: Pending,
  message = "Wallet request canceled",
  code: WalletProviderErrorCode = 4001,
) => {
  if (!pending.delete(item.id)) return;
  if (item.granting) {
    grants.delete(item.origin);
    void persistPermissions().catch(() => {});
    void publish().catch(() => {});
  }
  clearTimeout(item.timer);
  item.reject(new WalletProviderError(code, message));
  if (item.window !== undefined)
    void browser.windows.remove(item.window).catch(() => {});
};

const invalidate = (preserveConnect = false) => {
  epoch++;
  swaps.invalidate();
  grants.clear();
  void persistPermissions().catch(() => {});
  eligible.clear();
  for (const item of pending.values()) {
    if (preserveConnect && item.request.method === "connect")
      item.epoch = epoch;
    else cancel(item);
  }
  // Retire durable permissions as well as their in-memory eligibility. Otherwise
  // stale approvals could exhaust quota after lock/unlock in the same worker.
  retirement = store.update((next) => {
    next.approvals = [];
  });
  void retirement.catch(() => {});
};

const readSnapshot = async () => {
  await initialize();
  await retirement;
  const [vault, data] = await Promise.all([getThruputVault(), store.read()]);
  const marker = JSON.stringify([
    vault.sessionKey,
    vault.activePublicKey,
    vault.accounts,
    data.network,
    data.networkHash,
    data.selectedAccounts?.[data.networkHash],
  ]);
  if (marker !== sessionMarker) {
    permissionMarker = toHex0x(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(marker)),
      ),
    );
    const network = JSON.stringify([data.network, data.networkHash]);
    // Unlock hydrates public account metadata before publishing the session key.
    // Keep connect requests through those locked intermediate states; never keep
    // signatures, or a request crossing an actual unlocked -> locked transition.
    const unlocking = !previousSessionKey && network === previousNetwork;
    sessionMarker = marker;
    previousSessionKey = vault.sessionKey;
    previousNetwork = network;
    invalidate(unlocking);
    if (savedPermissions?.marker === permissionMarker && vault.sessionKey) {
      for (const [origin, accounts] of savedPermissions.grants)
        grants.set(origin, accounts);
    }
    savedPermissions = undefined;
    await persistPermissions();
  }
  return { vault, data, epoch };
};
let snapshotQueue = Promise.resolve();
const snapshot = () => {
  const result = snapshotQueue.then(readSnapshot);
  snapshotQueue = result.then(
    () => {},
    () => {},
  );
  return result;
};

const session = (
  origin: string,
  value: Awaited<ReturnType<typeof snapshot>>,
): WalletSession => ({
  networkHash: value.data.networkHash,
  accounts: value.vault.accounts
    .filter((a) => grants.get(origin)?.includes(a.address))
    .map(toProviderAccount),
});

const publish = async () => {
  const value = await snapshot();
  const updates = [...documents.values()].flatMap((sender) => {
    const current = session(sender.origin!, value);
    const serialized = JSON.stringify(current);
    if (publishedSessions.get(sender.documentId!) === serialized) return [];
    publishedSessions.set(sender.documentId!, serialized);
    return [{ sender, session: current }];
  });
  publication = publication.then(async () => {
    await Promise.all(
      updates.map(({ sender, session: current }) =>
        browser.tabs
          .sendMessage(
            sender.tab!.id!,
            {
              type: EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER,
              change: current,
            },
            {
              documentId: sender.documentId,
            } as browser.Tabs.SendMessageOptionsType,
          )
          .catch(() => {}),
      ),
    );
  });
  await publication;
};

const accountFor = (
  value: Awaited<ReturnType<typeof snapshot>>,
  address: string,
) => {
  const account = value.vault.accounts.find((a) => a.address === address);
  if (!value.vault.sessionKey || !account)
    throw new WalletProviderError(4100, "Unlock a software account first");
  return account;
};

const assertCurrent = async (expected: number) => {
  const value = await snapshot();
  if (value.epoch !== expected)
    throw new WalletProviderError(4100, "Wallet session changed");
  return value;
};

const assertGrant = (
  origin: string,
  account: string,
  value: Awaited<ReturnType<typeof snapshot>>,
) => {
  accountFor(value, account);
  if (origin !== ownOrigin() && !grants.get(origin)?.includes(account)) {
    throw new WalletProviderError(
      4100,
      "Account is not connected to this site",
    );
  }
};

const queueApproval = async (
  request: ApprovalRequest,
  requestId: string,
  origin: string,
  sender: ThruputSender,
) => {
  const value = await snapshot();
  if (origin !== ownOrigin()) assertRequestOpen(sender, requestId);
  if (!value.vault.accounts.length && request.method !== "connect")
    throw new WalletProviderError(4100, "Unlock a software account first");
  if (
    pending.size >= 8 ||
    [...pending.values()].some((p) => p.origin === origin)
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
  return new Promise<unknown>((resolve, reject) => {
    const id = crypto.randomUUID();
    const item: Pending = {
      id,
      requestId,
      origin,
      sender,
      request,
      epoch: value.epoch,
      resolve,
      reject,
      timer: setTimeout(
        () => cancel(item, "Wallet approval timed out"),
        115000,
      ),
    };
    pending.set(id, item);
    void (async () => {
      await connectThruput(value.data);
      await assertCurrent(item.epoch);
      if (origin !== ownOrigin()) await requireLiveThruputDocument(sender);
      if (!pending.has(id)) return;
      const popup = await browser.windows.create({
        url: browser.runtime.getURL(
          `index.html#${ROUTES.thruput}?approval=${id}`,
        ),
        type: "popup",
        width: 460,
        height: 720,
      });
      if (!popup?.id) throw new Error("Could not open wallet approval");
      if (!pending.has(id)) {
        await browser.windows.remove(popup.id);
        return;
      }
      item.window = popup.id;
      item.tab = popup.tabs?.[0]?.id;
      if (item.tab === undefined)
        item.tab = (await browser.tabs.query({ windowId: popup.id }))[0]?.id;
      if (item.tab === undefined)
        throw new Error("Could not identify wallet approval");
    })().catch((error: unknown) =>
      cancel(
        item,
        error instanceof Error
          ? error.message.slice(0, 1024)
          : "Could not prepare wallet approval",
        error instanceof WalletProviderError ? error.code : 4900,
      ),
    );
  });
};

const approvalFor = (id: string, sender: ThruputSender) => {
  const item = pending.get(id);
  if (!item || item.tab === undefined || item.tab !== sender.tab?.id) {
    throw new WalletProviderError(4100, "Approval is unavailable");
  }
  return item;
};

const reviewApproval = async (
  id: string,
  sender: ThruputSender,
): Promise<ThruputPendingReview> => {
  const item = approvalFor(id, sender);
  const value = await assertCurrent(item.epoch);
  if (item.origin !== ownOrigin())
    await requireLiveThruputDocument(item.sender);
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
  };
};

const decide = async (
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
    const value = await assertCurrent(item.epoch);
    if (item.origin !== ownOrigin())
      await requireLiveThruputDocument(item.sender);
    const client = await connectThruput(value.data);
    await assertCurrent(item.epoch);
    if (!pending.has(id))
      throw new WalletProviderError(4001, "Approval expired");
    if (item.request.method === "connect") {
      if (!selected.length || selected.length > 32)
        throw new WalletProviderError(-32602, "Select an account");
      selected.forEach((address) => accountFor(value, address));
      item.granting = true;
      grants.set(item.origin, [...new Set(selected)]);
      await persistPermissions();
      await publish();
      if (!pending.has(id) || epoch !== item.epoch) {
        grants.delete(item.origin);
        await persistPermissions();
        await publish();
        throw new WalletProviderError(4001, "Connection canceled");
      }
      item.resolve(session(item.origin, value));
    } else {
      const { params } = item.request;
      assertGrant(item.origin, params.account, value);
      const { transaction } = inspectThruputTransaction(
        params.transaction,
        accountFor(value, params.account),
      );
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
      await assertCurrent(item.epoch);
      if (!pending.has(id))
        throw new WalletProviderError(4001, "Approval expired");
      const approval: ThruputApproval = {
        origin: item.origin,
        account: params.account,
        networkHash: params.networkHash,
        ...signed,
      };
      await store.update((next) => {
        if (!pending.has(id) || epoch !== item.epoch)
          throw new WalletProviderError(4001, "Approval expired");
        next.approvals = next.approvals.filter(
          (a) => approvalScope(a) !== approvalScope(approval),
        );
        next.approvals.push(approval);
        if (
          next.approvals.length > 16 ||
          new TextEncoder().encode(JSON.stringify(next.approvals)).length >
            6 * 1024 * 1024
        ) {
          throw new WalletProviderError(
            -32002,
            "Wallet approval capacity reached",
          );
        }
      });
      await assertCurrent(item.epoch);
      if (item.origin !== ownOrigin())
        await requireLiveThruputDocument(item.sender);
      if (!pending.has(id))
        throw new WalletProviderError(4001, "Approval expired");
      assertGrant(item.origin, params.account, await snapshot());
      eligible.set(approvalScope(approval), signed.hash);
      item.resolve(signed);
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

const submit = async (
  params: Extract<ProviderRequest, { method: "submitTransaction" }>["params"],
  origin: string,
  sender: ThruputSender,
) => {
  const value = await snapshot();
  assertGrant(origin, params.account, value);
  if (params.networkHash !== value.data.networkHash)
    throw new WalletProviderError(4901, "Wrong Thruput network");
  const scope = approvalScope({ origin, ...params });
  const approved = value.data.approvals.find(
    (a) =>
      approvalScope(a) === scope &&
      a.hash === eligible.get(scope) &&
      a.signedTransaction === params.signedTransaction,
  );
  if (!approved)
    throw new WalletProviderError(4100, "These signed bytes are not approved");
  const client = await connectThruput(value.data);
  await assertCurrent(value.epoch);
  if (origin !== ownOrigin()) await requireLiveThruputDocument(sender);
  await store.update((next) => {
    if (epoch !== value.epoch || eligible.get(scope) !== approved.hash)
      throw new WalletProviderError(4100, "Approval expired");
    assertGrant(origin, params.account, value);
    const index = next.approvals.findIndex(
      (a) =>
        approvalScope(a) === scope &&
        a.signedTransaction === params.signedTransaction,
    );
    if (index === -1)
      throw new WalletProviderError(4100, "Approval already consumed");
    next.approvals.splice(index, 1);
    if (next.outgoing.length >= 128)
      throw new WalletProviderError(
        -32002,
        "Review old transaction records before sending",
      );
    if (
      !next.outgoing.some(
        (r) => r.hash === approved.hash && r.networkHash === params.networkHash,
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
  if (origin !== ownOrigin()) await requireLiveThruputDocument(sender);
  if (epoch !== value.epoch)
    throw new WalletProviderError(4100, "Wallet session changed");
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

const provider = async (
  raw: unknown,
  requestId: string,
  sender: ThruputSender,
) => {
  const origin = requireThruputOrigin(sender);
  const request = parseProviderRequest(raw);
  const value = await snapshot();
  assertRequestOpen(sender, requestId);
  if (documents.size >= 256 && !documents.has(sender.documentId!)) {
    throw new WalletProviderError(-32002, "Too many connected documents");
  }
  documents.set(sender.documentId!, sender);
  if (!publishedSessions.has(sender.documentId!))
    publishedSessions.set(
      sender.documentId!,
      JSON.stringify(session(origin, value)),
    );
  switch (request.method) {
    case "getSession":
      return session(origin, value);
    case "disconnect":
      await revoke(origin);
      return null;
    case "getCapabilities":
      assertGrant(origin, request.params.account, value);
      if (request.params.networkHash !== value.data.networkHash)
        throw new WalletProviderError(4901, "Wrong Thruput network");
      return { ...request.params, atomicBatch: { maxCalls: 16 } };
    case "connect":
    case "signTransaction":
      return queueApproval(request, requestId, origin, sender);
    case "submitTransaction":
      return submit(request.params, origin, sender);
    default:
      throw new WalletProviderError(4200, "Unsupported wallet method");
  }
};

const revoke = async (origin: string) => {
  for (const request of incomingRequests.values())
    if (request.origin === origin) request.canceled = true;
  grants.delete(origin);
  await persistPermissions();
  for (const item of pending.values()) if (item.origin === origin) cancel(item);
  for (const scope of eligible.keys())
    if (JSON.parse(scope)[0] === origin) eligible.delete(scope);
  const delivered = publish();
  await store.update((next) => {
    next.approvals = next.approvals.filter((a) => a.origin !== origin);
  });
  await delivered;
};

const ui = async (
  message: Record<string, unknown>,
  sender: ThruputSender,
): Promise<unknown> => {
  requireThruputUi(sender);
  // The mode decides which home screen opens, so it must not need an unlock.
  if (message.action === ThruputUiAction.MODE)
    return (await store.read()).thruputMode === true;
  if (message.action === ThruputUiAction.SET_MODE) {
    const enabled = message.enabled;
    if (typeof enabled !== "boolean")
      throw new WalletProviderError(-32602, "Invalid Thruput mode");
    await store.update((next) => {
      next.thruputMode = enabled;
    });
    return enabled;
  }
  const value = await snapshot();
  const data = value.data;
  switch (message.action) {
    case ThruputUiAction.STATE:
      return {
        network: data.network,
        networkHash: data.networkHash,
        accounts: value.vault.accounts,
        sites: [...grants.keys()],
        outgoing: value.vault.sessionKey ? data.outgoing : [],
        locked: !value.vault.sessionKey,
        selectedAccount: data.selectedAccounts?.[data.networkHash],
      } satisfies ThruputState;
    case ThruputUiAction.APPROVAL:
      return reviewApproval(requestText(message.id), sender);
    case ThruputUiAction.DECIDE:
      if (
        typeof message.accepted !== "boolean" ||
        !Array.isArray(message.accounts)
      )
        throw new WalletProviderError(-32602, "Invalid approval decision");
      return decide(
        requestText(message.id),
        message.accepted,
        message.accounts.map(parseWalletIdentifier),
        sender,
      );
    default:
      break;
  }
  if (!value.vault.sessionKey)
    throw new WalletProviderError(4100, "Unlock the wallet first");
  if (message.action === ThruputUiAction.SELECT_ACCOUNT) {
    const address = parseWalletIdentifier(message.account);
    accountFor(value, address);
    invalidate();
    await store.update((next) => {
      next.selectedAccounts ||= {};
      next.selectedAccounts[data.networkHash] = address;
      next.approvals = [];
    });
    await publish();
    return null;
  }
  if (message.action === ThruputUiAction.IMPORT) {
    const password = requestText(message.password);
    const input =
      message.kind === "thruput-prototype-v1"
        ? {
            kind: "thruput-prototype-v1" as const,
            mnemonic: requestText(message.mnemonic, 4096),
            index: Number(message.index),
          }
        : message.kind === "thruput-seed-v1"
          ? {
              kind: "thruput-seed-v1" as const,
              seed: requestText(message.seed, 66),
            }
          : undefined;
    if (!input)
      throw new WalletProviderError(-32602, "Unsupported import format");
    const result = await importThruputAccount(input, password);
    invalidate();
    await publish();
    return result;
  }
  if (message.action === ThruputUiAction.REVOKE) {
    await revoke(requestText(message.origin));
    return null;
  }
  if (message.action === ThruputUiAction.NETWORK) {
    const network = requestText(message.network) as ThruputNetwork;
    if (
      !Object.values(ThruputNetwork).includes(network) ||
      (network === ThruputNetwork.LOCALNET && !IS_LOCALNET_AVAILABLE)
    )
      throw new WalletProviderError(-32602, "Unsupported network");
    const networkHash = THRUPUT_NETWORKS[network].networkHash;
    await connectThruput({ network, networkHash });
    await assertCurrent(value.epoch);
    invalidate();
    await store.update((next) => {
      next.network = network;
      next.networkHash = networkHash;
      next.approvals = [];
    });
    await publish();
    return null;
  }
  if (message.action === ThruputUiAction.OBSERVE) {
    const hash = parseWalletIdentifier(message.hash),
      networkHash = parseWalletNetworkHash(message.networkHash);
    const record = data.outgoing.find(
      (r) => r.hash === hash && r.networkHash === networkHash,
    );
    if (!record) throw new WalletProviderError(-32602, "Unknown transaction");
    const client = await connectThruput(record);
    let committed = record.blockHeight !== undefined;
    const receipt = await client
      .getTransactionReceipt({
        transactionHash: hashFromBase58(hash),
      })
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
    }
    if (receipt)
      await saveThruputObservation(store, networkHash, hash, {
        outcome: receiptOutcome(receipt),
        blockHeight: receipt.blockHeight.toString(),
        execution: encodeEvidence(receipt.execution),
      });
    return receipt
      ? {
          committed: true,
          success:
            receiptOutcome(receipt) === ThruputOutcome.UNKNOWN
              ? undefined
              : receiptOutcome(receipt) === ThruputOutcome.CONFIRMED,
        }
      : { committed };
  }
  if (message.action === ThruputUiAction.ACKNOWLEDGE) {
    if (message.confirmRisk !== true)
      throw new WalletProviderError(
        -32602,
        "Explicit acknowledgement required",
      );
    const hash = parseWalletIdentifier(message.hash),
      networkHash = parseWalletNetworkHash(message.networkHash);
    await store.update((next) => {
      next.outgoing = next.outgoing.filter(
        (r) => r.hash !== hash || r.networkHash !== networkHash,
      );
    });
    return null;
  }
  const account = accountFor(value, parseWalletIdentifier(message.account));
  const authorizeSwap = async () => {
    const current = await assertCurrent(value.epoch);
    accountFor(current, account.address);
    if (!current.vault.sessionKey)
      throw new WalletProviderError(4100, "Unlock the wallet first");
    return current.vault.sessionKey;
  };
  switch (message.action) {
    case ThruputUiAction.SWAP_INFO:
      return swaps.info(data, account);
    case ThruputUiAction.SWAP_QUOTE:
      if (typeof message.slippageBps !== "number")
        throw new WalletProviderError(-32602, "Invalid swap parameters");
      return swaps.quote(
        data,
        account,
        {
          tokenIn: parseWalletIdentifier(message.tokenIn),
          tokenOut: parseWalletIdentifier(message.tokenOut),
        },
        requestText(message.amount, 100),
        message.slippageBps,
        value.epoch,
      );
    case ThruputUiAction.SWAP_CONFIRM:
      if (message.accepted !== true)
        throw new WalletProviderError(4001, "Swap confirmation required");
      return swaps.confirm(
        data,
        account,
        requestText(message.id, 36),
        value.epoch,
        authorizeSwap,
      );
    case ThruputUiAction.SWAP_RESUME:
      if (message.accepted !== true)
        throw new WalletProviderError(
          4001,
          "Queue processing confirmation required",
        );
      return swaps.resume(
        data,
        account,
        requestText(message.id, 36),
        authorizeSwap,
      );
    case ThruputUiAction.SWAP_RETRY:
      if (message.accepted !== true)
        throw new WalletProviderError(4001, "Swap confirmation required");
      return swaps.retry(
        data,
        account,
        requestText(message.id, 36),
        authorizeSwap,
      );
    case ThruputUiAction.SWAP_DISMISS:
      await swaps.dismiss(account.address, requestText(message.id, 36));
      return null;
    default:
      break;
  }
  const client = await connectThruput(data);
  await assertCurrent(value.epoch);
  const tokens = trackedThruputTokens(data);
  switch (message.action) {
    case ThruputUiAction.PORTFOLIO: {
      const updated = await refreshThruputTokens(store, data, () => {
        if (epoch !== value.epoch)
          throw new WalletProviderError(4100, "Wallet session changed");
      });
      await assertCurrent(value.epoch);
      const discovered = new Set(
        (updated.discoveredTokens?.[data.networkHash] || []).map(
          (token) => token.address,
        ),
      );
      const balances = await loadThruputPortfolio(
        client,
        account.address,
        trackedThruputTokens(updated),
      );
      return balances.map((balance) => ({
        ...balance,
        discovered: discovered.has(balance.address),
        manual: (updated.tokens[data.networkHash] || []).some(
          (token) => token.address === balance.address,
        ),
      }));
    }
    case ThruputUiAction.ADD_TOKEN: {
      const token = await loadThruputToken(
        client,
        parseWalletIdentifier(message.token),
      );
      await assertCurrent(value.epoch);
      await store.update((next) => {
        if (epoch !== value.epoch)
          throw new WalletProviderError(4100, "Wallet session changed");
        const list = next.tokens[data.networkHash] || [];
        if (list.length >= 64)
          throw new WalletProviderError(-32602, "Token limit reached");
        next.tokens[data.networkHash] = [
          ...list.filter((t) => t.address !== token.address),
          token,
        ];
      });
      return token;
    }
    case ThruputUiAction.REMOVE_TOKEN: {
      const token = parseWalletIdentifier(message.token);
      await store.update((next) => {
        next.tokens[data.networkHash] = (
          next.tokens[data.networkHash] || []
        ).filter((t) => t.address !== token);
      });
      return null;
    }
    case ThruputUiAction.AIRDROP: {
      return fundThruputAccount(
        store,
        client,
        data.networkHash,
        account.address,
      );
    }
    case ThruputUiAction.PREPARE_TRANSFER: {
      if (
        data.outgoing.some(
          (r) =>
            r.account === account.address &&
            r.networkHash === data.networkHash &&
            unresolved(r),
        )
      )
        throw new WalletProviderError(
          -32002,
          "Observe the unresolved transfer before sending again",
        );
      const token = tokens.find(
        (t) => t.address === parseWalletIdentifier(message.token),
      );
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
    }
    case ThruputUiAction.SEND: {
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
    }
    case ThruputUiAction.SIMULATE: {
      const item = approvalFor(requestText(message.id), sender);
      if (item.request.method !== "signTransaction")
        throw new WalletProviderError(-32602, "No transaction to simulate");
      const { transaction } = inspectThruputTransaction(
        item.request.params.transaction,
        account,
      );
      if (transaction.contracts_to_deploy.length)
        throw new WalletProviderError(
          4200,
          "Attached contract code is not supported by invocation simulation",
        );
      const result = await simulateThruput(data, transaction);
      await assertCurrent(item.epoch);
      return JSON.parse(
        JSON.stringify(
          {
            ...result,
            events: result.events.map((event) => ({
              ...event,
              address: toBase58(event.address),
            })),
          },
          (_, entry: unknown) =>
            typeof entry === "bigint"
              ? entry.toString()
              : entry instanceof Uint8Array
                ? toHex0x(entry)
                : entry,
        ),
      );
    }
    case ThruputUiAction.HISTORY: {
      if (message.networkHash !== data.networkHash)
        throw new WalletProviderError(4901, "History network changed");
      const result = await loadThruputHistory(
        client,
        account.address,
        tokens,
        parseHistoryCursors(message.cursors, Math.max(65, tokens.length)),
      );
      await assertCurrent(value.epoch);
      return result;
    }
    default:
      throw new WalletProviderError(4200, "Unsupported wallet action");
  }
};

export const handleThruputMessage = async (
  input: unknown,
  sender: ThruputSender,
) => {
  let counted = false;
  let incomingId: string | undefined;
  try {
    const message = requestRecord(input);
    if (message.type === EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER) {
      if (activeExternalRequests >= 64)
        throw new WalletProviderError(-32002, "Too many wallet requests");
      activeExternalRequests++;
      counted = true;
    }
    if (message.type === SERVICE_TYPES.THRUPUT_UI)
      return { result: await ui(message, sender) };
    const origin = requireThruputOrigin(sender);
    const id = requestText(message.id, 36);
    if (!/^[a-f0-9-]{36}$/.test(id))
      throw new WalletProviderError(-32602, "Invalid request ID");
    if (message.type === EXTERNAL_SERVICE_TYPES.THRUPUT_CANCEL) {
      const incoming = incomingRequests.get(incomingKey(sender, id));
      if (incoming) incoming.canceled = true;
      for (const item of pending.values())
        if (
          item.origin === origin &&
          item.requestId === id &&
          item.sender.documentId === sender.documentId
        )
          cancel(item);
      return { result: null };
    }
    const key = incomingKey(sender, id);
    if (incomingRequests.has(key))
      throw new WalletProviderError(-32002, "Duplicate wallet request");
    incomingId = key;
    incomingRequests.set(key, { origin, canceled: false });
    return { result: await provider(message.request, id, sender) };
  } catch (error) {
    return {
      error: {
        code: error instanceof WalletProviderError ? error.code : -32603,
        message:
          error instanceof Error
            ? error.message.slice(0, 1024)
            : "Wallet request failed",
      },
    };
  } finally {
    if (counted) activeExternalRequests--;
    if (incomingId) incomingRequests.delete(incomingId);
  }
};

export const initThruputLifecycle = () => {
  browser.windows.onRemoved.addListener((id) => {
    for (const item of pending.values()) if (item.window === id) cancel(item);
  });
  browser.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId !== 0) return;
    for (const [id, sender] of documents)
      if (sender.tab?.id === details.tabId) {
        documents.delete(id);
        publishedSessions.delete(id);
      }
    for (const item of pending.values())
      if (item.sender.tab?.id === details.tabId) cancel(item);
  });
  browser.tabs.onRemoved.addListener((id) => {
    for (const [document, sender] of documents)
      if (sender.tab?.id === id) {
        documents.delete(document);
        publishedSessions.delete(document);
      }
    for (const item of pending.values())
      if (item.sender.tab?.id === id) cancel(item);
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (
      (area === "session" &&
        Object.keys(changes).some((key) => key !== PERMISSIONS_KEY)) ||
      (area === "local" && ("temporaryStore" in changes || "keyId" in changes))
    ) {
      void publish().catch(() => {
        invalidate();
      });
    }
  });
};
