import browser from "webextension-polyfill";

import {
  browserLocalStorage,
  dataStorageAccess,
} from "background/helpers/dataStorageAccess";

import {
  cancel,
  forgetTab,
  invalidate,
  pending,
  PERMISSIONS_KEY,
  publish,
} from "./session";
import { migrateToTestNetworks } from "./stellarNetworks";

/** Starts the Thruput listeners. Call once when the service worker starts. */
export const initThruputLifecycle = () => {
  void migrateToTestNetworks(dataStorageAccess(browserLocalStorage)).catch(
    () => {},
  );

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
