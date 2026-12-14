import browser from "webextension-polyfill";
import { toHex0x } from "@thruputchain/client";
import {
  WalletProviderError,
  type WalletProviderErrorCode,
  type WalletSession,
} from "@thruputchain/client/provider";

import { EXTERNAL_SERVICE_TYPES } from "@shared/constants/services";
import { toProviderAccount } from "thruput/accounts";

import { type ApprovalRequest, ownOrigin, store } from "./context";
import type { DescribedOperation } from "./operations";
import type { ThruputSender } from "./policy";
import { getThruputVault } from "./vault";

/**
 * The wallet session: connected sites, pending approvals and the epoch.
 *
 * The epoch changes when the vault, the accounts, the network or the selected
 * account changes. Work that started in an older epoch must stop: it checks
 * the epoch again with `assertCurrent` before each step that has effect.
 */

export interface Pending {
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
  /** A `signOperation` request, typed before its window opens. */
  operation?: DescribedOperation;
  timer: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

export type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;

// Session permissions survive idle worker suspension, but not a new vault
// session: the marker includes a hash of the session key.
export const PERMISSIONS_KEY = "thruputPermissions";

/** Connected sites and the accounts that each one can use. */
export const grants = new Map<string, string[]>();
/** Signed transactions that each approval scope can submit once. */
export const eligible = new Map<string, string>();
/** Approvals that wait for the user. */
export const pending = new Map<string, Pending>();

/**
 * A transfer that the wallet built for its own Send screen. The user reviews
 * it in the popup, and Send signs exactly these bytes, once.
 */
export interface PreparedTransfer {
  account: string;
  networkHash: string;
  transaction: string;
  epoch: number;
  expiresAt: number;
}
/** Transfers that the Send screen can still confirm, by random ID. */
export const prepared = new Map<string, PreparedTransfer>();
/** Documents that used the provider, by document ID. */
export const documents = new Map<string, ThruputSender>();
export const publishedSessions = new Map<string, string>();

let savedPermissions:
  | { marker: string; grants: [string, string[]][] }
  | undefined;
let permissionMarker = "";
let permissionWrite = Promise.resolve();
let epoch = 0;
let sessionMarker = "";
let previousSessionKey = "";
let previousNetwork = "";
let ready: Promise<void> | undefined;
let publication = Promise.resolve();
let retirement: Promise<unknown> = Promise.resolve();
let snapshotQueue = Promise.resolve();

export const currentEpoch = () => epoch;

export const persistPermissions = () => {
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

const isSavedPermissions = (
  value: unknown,
): value is { marker: string; grants: [string, string[]][] } =>
  !!value &&
  typeof value === "object" &&
  "marker" in value &&
  typeof value.marker === "string" &&
  "grants" in value &&
  Array.isArray(value.grants) &&
  value.grants.every(
    (entry) =>
      Array.isArray(entry) &&
      entry.length === 2 &&
      typeof entry[0] === "string" &&
      Array.isArray(entry[1]) &&
      entry[1].every((address: unknown) => typeof address === "string"),
  );

/**
 * Keeps extension storage out of reach of content scripts. Thruput keeps
 * permissions in session storage and signed transactions in local storage.
 */
const restrictStorageAccess = async () => {
  for (const area of [browser.storage.local, browser.storage.session]) {
    const restrictable = area as typeof area & {
      setAccessLevel?: (options: { accessLevel: string }) => Promise<void>;
    };
    await restrictable.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
  }
};

// Thruput uses storage only after the restriction is set. If it cannot be
// set, every Thruput request fails.
const initialize = () => {
  if (!ready)
    ready = (async () => {
      await restrictStorageAccess();
      // Signatures from an earlier worker are never submitted.
      await store.update((next) => {
        next.approvals = [];
      });
      const saved = (await browser.storage.session.get(PERMISSIONS_KEY))[
        PERMISSIONS_KEY
      ];
      if (isSavedPermissions(saved)) savedPermissions = saved;
    })();
  return ready;
};

export const cancel = (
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

/**
 * Starts a new epoch. Ends grants, eligibility, prepared transfers and
 * pending approvals.
 */
export const invalidate = (preserveConnect = false) => {
  epoch++;
  grants.clear();
  void persistPermissions().catch(() => {});
  eligible.clear();
  prepared.clear();
  for (const item of pending.values()) {
    if (preserveConnect && item.request.method === "connect")
      item.epoch = epoch;
    else cancel(item);
  }
  // Retire durable approvals as well as their in-memory eligibility, so that
  // stale approvals cannot fill the quota after lock and unlock.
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
    // Unlock loads public account metadata before it publishes the session
    // key. Keep connect requests through those locked steps. Never keep
    // signatures, or a request across a real unlocked-to-locked change.
    const isUnlocking = !previousSessionKey && network === previousNetwork;
    sessionMarker = marker;
    previousSessionKey = vault.sessionKey;
    previousNetwork = network;
    invalidate(isUnlocking);
    if (savedPermissions?.marker === permissionMarker && vault.sessionKey) {
      for (const [origin, accounts] of savedPermissions.grants)
        grants.set(origin, accounts);
    }
    savedPermissions = undefined;
    await persistPermissions();
  }
  return { vault, data, epoch };
};

/** Reads the vault and storage, one reader at a time. */
export const snapshot = () => {
  const result = snapshotQueue.then(readSnapshot);
  snapshotQueue = result.then(
    () => {},
    () => {},
  );
  return result;
};

export const sessionFor = (origin: string, value: Snapshot): WalletSession => ({
  networkHash: value.data.networkHash,
  accounts: value.vault.accounts
    .filter((account) => grants.get(origin)?.includes(account.address))
    .map(toProviderAccount),
});

/** Sends each connected document its session when it changes. */
export const publish = async () => {
  const value = await snapshot();
  const updates = [...documents.values()].flatMap((sender) => {
    const current = sessionFor(sender.origin!, value);
    const serialized = JSON.stringify(current);
    if (publishedSessions.get(sender.documentId!) === serialized) return [];
    publishedSessions.set(sender.documentId!, serialized);
    return [{ sender, session: current }];
  });
  publication = publication.then(async () => {
    await Promise.all(
      updates.map(({ sender, session }) =>
        browser.tabs
          .sendMessage(
            sender.tab!.id!,
            { type: EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER, change: session },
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

export const accountFor = (value: Snapshot, address: string) => {
  const account = value.vault.accounts.find((a) => a.address === address);
  if (!value.vault.sessionKey || !account)
    throw new WalletProviderError(4100, "Unlock a software account first");
  return account;
};

export const assertCurrent = async (expected: number) => {
  const value = await snapshot();
  if (value.epoch !== expected)
    throw new WalletProviderError(4100, "Wallet session changed");
  return value;
};

export const assertGrant = (
  origin: string,
  account: string,
  value: Snapshot,
) => {
  accountFor(value, account);
  if (origin !== ownOrigin() && !grants.get(origin)?.includes(account)) {
    throw new WalletProviderError(
      4100,
      "Account is not connected to this site",
    );
  }
};

/** Forgets the documents in a tab, and ends their pending approvals. */
export const forgetTab = (tabId: number) => {
  for (const [id, sender] of documents)
    if (sender.tab?.id === tabId) {
      documents.delete(id);
      publishedSessions.delete(id);
    }
  for (const item of pending.values())
    if (item.sender.tab?.id === tabId) cancel(item);
};
