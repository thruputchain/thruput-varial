import browser from "webextension-polyfill";

import {
  cancel,
  forgetTab,
  invalidate,
  pending,
  PERMISSIONS_KEY,
  publish,
} from "./session";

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

/** Starts the Thruput listeners. Call once when the service worker starts. */
export const initThruputLifecycle = () => {
  void restrictStorageAccess().catch(() => {});

  browser.windows.onRemoved.addListener((windowId) => {
    for (const item of pending.values())
      if (item.window === windowId) cancel(item);
  });
  // A new page in a tab is a new document. Its sessions and approvals end.
  browser.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) forgetTab(details.tabId);
  });
  browser.tabs.onRemoved.addListener(forgetTab);
  // Lock, unlock and account changes update the session for connected pages.
  browser.storage.onChanged.addListener((changes, area) => {
    const isSessionChange =
      area === "session" &&
      Object.keys(changes).some((key) => key !== PERMISSIONS_KEY);
    const isKeyChange =
      area === "local" && ("temporaryStore" in changes || "keyId" in changes);
    if (isSessionChange || isKeyChange) {
      void publish().catch(() => {
        invalidate();
      });
    }
  });
};
