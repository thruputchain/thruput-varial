import browser from "webextension-polyfill";
import type { ProviderRequest } from "@thruputchain/client/provider";

import {
  ThruputOutcome,
  type ThruputApproval,
  type ThruputOutgoing,
} from "thruput/types";
import { THRUPUT_STORAGE_KEY, ThruputStore } from "./storage";

export type SigningRequest = Extract<
  ProviderRequest,
  { method: "signTransaction" }
>;
export type OperationRequest = Extract<
  ProviderRequest,
  { method: "signOperation" }
>;
export type ApprovalRequest =
  | SigningRequest
  | OperationRequest
  | Extract<ProviderRequest, { method: "connect" }>;

/** The single writer for Thruput data in `browser.storage.local`. */
export const store = new ThruputStore({
  read: async () =>
    (await browser.storage.local.get(THRUPUT_STORAGE_KEY))[THRUPUT_STORAGE_KEY],
  write: async (value) =>
    browser.storage.local.set({ [THRUPUT_STORAGE_KEY]: value }),
});

/** The origin of the wallet's own requests, for example Send. */
export const ownOrigin = () => browser.runtime.getURL("");

export const approvalScope = (
  approval: Pick<ThruputApproval, "origin" | "account" | "networkHash">,
) => JSON.stringify([approval.origin, approval.account, approval.networkHash]);

export const isUnresolved = (record: ThruputOutgoing) =>
  record.outcome === ThruputOutcome.UNKNOWN ||
  record.outcome === ThruputOutcome.SUBMITTED;
