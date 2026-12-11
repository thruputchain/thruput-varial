import {
  parseWalletIdentifier,
  WalletProviderError,
} from "@thruputchain/client/provider";

import { ThruputUiAction } from "thruput/types";

import { connectThruput } from "../network";
import { requireThruputUi, type ThruputSender } from "../policy";
import { accountFor, assertCurrent, snapshot } from "../session";
import { trackedThruputTokens } from "../tokens";
import { decideApproval, getApproval, simulate } from "./approvals";
import {
  addToken,
  airdrop,
  lookupToken,
  portfolio,
  removeToken,
} from "./tokens";
import {
  acknowledge,
  history,
  observe,
  prepareTransfer,
  send,
} from "./transfers";
import type { AccountRequest, SessionRequest, UiRequest } from "./types";
import {
  addNetwork,
  changeNetwork,
  editNetwork,
  getMode,
  getState,
  importAccount,
  probeNetwork,
  removeNetwork,
  resetNetwork,
  revokeSite,
  selectAccount,
  setMode,
} from "./wallet";

// Each table adds a check to the one before it.

/** No wallet session needed. */
const NO_SESSION: Partial<
  Record<ThruputUiAction, (request: UiRequest) => unknown>
> = {
  [ThruputUiAction.MODE]: getMode,
  [ThruputUiAction.SET_MODE]: setMode,
};

/** Works while the wallet is locked. */
const LOCKED: Partial<
  Record<ThruputUiAction, (request: SessionRequest) => unknown>
> = {
  [ThruputUiAction.STATE]: getState,
  [ThruputUiAction.APPROVAL]: getApproval,
  [ThruputUiAction.DECIDE]: decideApproval,
};

/** Needs an unlocked wallet. */
const UNLOCKED: Partial<
  Record<ThruputUiAction, (request: SessionRequest) => unknown>
> = {
  [ThruputUiAction.SELECT_ACCOUNT]: selectAccount,
  [ThruputUiAction.IMPORT]: importAccount,
  [ThruputUiAction.REVOKE]: revokeSite,
  [ThruputUiAction.RESET_NETWORK]: resetNetwork,
  [ThruputUiAction.NETWORK]: changeNetwork,
  [ThruputUiAction.PROBE_NETWORK]: probeNetwork,
  [ThruputUiAction.ADD_NETWORK]: addNetwork,
  [ThruputUiAction.EDIT_NETWORK]: editNetwork,
  [ThruputUiAction.REMOVE_NETWORK]: removeNetwork,
  [ThruputUiAction.OBSERVE]: observe,
  [ThruputUiAction.ACKNOWLEDGE]: acknowledge,
};

/** Needs an unlocked account and a verified RPC client. */
const ACCOUNT: Partial<
  Record<ThruputUiAction, (request: AccountRequest) => unknown>
> = {
  [ThruputUiAction.PORTFOLIO]: portfolio,
  [ThruputUiAction.LOOKUP_TOKEN]: lookupToken,
  [ThruputUiAction.ADD_TOKEN]: addToken,
  [ThruputUiAction.REMOVE_TOKEN]: removeToken,
  [ThruputUiAction.AIRDROP]: airdrop,
  [ThruputUiAction.PREPARE_TRANSFER]: prepareTransfer,
  [ThruputUiAction.SEND]: send,
  [ThruputUiAction.SIMULATE]: simulate,
  [ThruputUiAction.HISTORY]: history,
};

/** Handles one action from the wallet's own pages. */
/** Finds a handler. Names such as "constructor" do not match. */
const handlerFor = <T>(
  table: Partial<Record<ThruputUiAction, T>>,
  action: unknown,
): T | undefined =>
  typeof action === "string" && Object.hasOwn(table, action)
    ? table[action as ThruputUiAction]
    : undefined;

export const handleThruputUiMessage = async (
  message: Record<string, unknown>,
  sender: ThruputSender,
): Promise<unknown> => {
  requireThruputUi(sender);
  const action = message.action as ThruputUiAction;

  const noSession = handlerFor(NO_SESSION, action);
  if (noSession) return noSession({ message, sender });

  const value = await snapshot();
  const locked = handlerFor(LOCKED, action);
  if (locked) return locked({ message, sender, value });

  if (!value.vault.sessionKey)
    throw new WalletProviderError(4100, "Unlock the wallet first");
  const unlocked = handlerFor(UNLOCKED, action);
  if (unlocked) return unlocked({ message, sender, value });

  const handler = handlerFor(ACCOUNT, action);
  if (!handler)
    throw new WalletProviderError(4200, "Unsupported wallet action");
  const account = accountFor(value, parseWalletIdentifier(message.account));
  const client = await connectThruput(value.data);
  await assertCurrent(value.epoch);
  return handler({
    message,
    sender,
    value,
    account,
    client,
    tokens: trackedThruputTokens(value.data),
  });
};
