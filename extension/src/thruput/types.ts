import type { ThruputAccount } from "./accounts";
import type {
  ThruputCustomNetwork,
  ThruputNetworkId,
  ThruputNetworkSelection,
  ThruputToken,
} from "./networks";
import type { ThruputTransactionReview } from "./transactions";

export enum ThruputOutcome {
  UNKNOWN = "unknown",
  SUBMITTED = "submitted",
  CONFIRMED = "confirmed",
  FAILED = "failed",
}

export interface ThruputOutgoing extends ThruputNetworkSelection {
  hash: string;
  signedTransaction: string;
  admission?: string;
  blockHeight?: string;
  execution?: string;
  account: string;
  createdAt: number;
  outcome: ThruputOutcome;
  diagnostic?: string;
}

export interface ThruputApproval {
  origin: string;
  account: string;
  networkHash: string;
  signedTransaction: string;
  hash: string;
}

export interface ThruputState extends ThruputNetworkSelection {
  accounts: ThruputAccount[];
  sites: string[];
  outgoing: ThruputOutgoing[];
  locked: boolean;
  selectedAccount?: string;
  customNetworks: ThruputCustomNetwork[];
  /** The Futurenet identity that the wallet trusts, also after a reset. */
  futurenetHash: string;
}

export enum ThruputHistoryKind {
  /** A transaction from this account that is not a known transfer. */
  TRANSACTION = "transaction",
  /** A token transfer from this account. */
  SENT = "sent",
  /** A token transfer to this account. */
  RECEIVED = "received",
}

export interface ThruputHistoryRow {
  id: string;
  kind: ThruputHistoryKind;
  hash: string;
  height: string;
  /** Block time in milliseconds since 1970, when the node reports it. */
  time?: number;
  token?: ThruputToken;
  rawAmount?: string;
  /** The other account of a transfer, in base58. */
  counterparty?: string;
  /**
   * Whether execution failed, from the receipt. Absent when the receipt
   * could not be read. A received transfer succeeded: its event exists.
   */
  failed?: boolean;
}

export interface ThruputHistoryCursors {
  transactions?: string | null;
  tokens: Record<string, string | null | undefined>;
}

export interface ThruputHistoryPage {
  skippedTransfers?: boolean;
  rows: ThruputHistoryRow[];
  cursors: ThruputHistoryCursors;
  hasMore: boolean;
  unavailable: string[];
  coverage: { source: string; oldestBlock: string; latestBlock: string }[];
}

export interface ThruputBalance extends ThruputToken {
  manual?: boolean;
  balance?: string;
  error?: string;
}

/**
 * A SignedOp operation that a site asks the account to sign. The request is
 * typed from the verifying contract's on-chain spec, never by the site.
 */
export interface ThruputOperationReview {
  /** The contract that verifies and acts on the operation, in base58. */
  verifyingContract: string;
  /** A name that the wallet knows for the contract, such as a token. */
  verifyingContractName?: string;
  requestType: string;
  /** The decoded request, as text. */
  request: string;
  expiryHeight: string;
  /** Blocks from the chain tip to the expiry, when the wallet typed it. */
  blocksLeft: string;
  nonce: string;
}

export interface ThruputPendingReview {
  id: string;
  origin: string;
  networkHash: string;
  accounts: ThruputAccount[];
  account?: string;
  transaction?: ThruputTransactionReview;
  operation?: ThruputOperationReview;
}

export enum ThruputUiAction {
  SELECT_ACCOUNT = "selectAccount",
  IMPORT = "import",
  STATE = "state",
  MODE = "mode",
  SET_MODE = "setMode",
  NETWORK = "network",
  RESET_NETWORK = "resetNetwork",
  PROBE_NETWORK = "probeNetwork",
  ADD_NETWORK = "addNetwork",
  EDIT_NETWORK = "editNetwork",
  REMOVE_NETWORK = "removeNetwork",
  PORTFOLIO = "portfolio",
  LOOKUP_TOKEN = "lookupToken",
  ADD_TOKEN = "addToken",
  REMOVE_TOKEN = "removeToken",
  AIRDROP = "airdrop",
  PREPARE_TRANSFER = "prepareTransfer",
  SEND = "send",
  OBSERVE = "observe",
  ACKNOWLEDGE = "acknowledge",
  REVOKE = "revoke",
  APPROVAL = "approval",
  DECIDE = "decide",
  SIMULATE = "simulate",
  HISTORY = "history",
}

type NoInput = Record<string, never>;
type AccountInput = { account: string };
type RecordInput = { hash: string; networkHash: string };

export type ThruputImportInput = { password: string } & (
  | { kind: "thruput-prototype-v1"; mnemonic: string; index: number }
  | { kind: "thruput-seed-v1"; seed: string }
);

/**
 * A transfer that the background built and keeps. The Send screen shows the
 * review, and confirms the transfer by its ID.
 */
export interface ThruputPreparedTransfer {
  id: string;
  networkHash: string;
  review: ThruputTransactionReview;
}

/**
 * The input and result of each popup action. The popup and the background
 * share this map. The background still checks every input at run time.
 */
export interface ThruputUiRequests {
  [ThruputUiAction.MODE]: { input: NoInput; result: boolean };
  [ThruputUiAction.SET_MODE]: { input: { enabled: boolean }; result: boolean };
  [ThruputUiAction.STATE]: { input: NoInput; result: ThruputState };
  [ThruputUiAction.APPROVAL]: {
    input: { id: string };
    result: ThruputPendingReview;
  };
  [ThruputUiAction.DECIDE]: {
    input: { id: string; accepted: boolean; accounts: string[] };
    result: null;
  };
  [ThruputUiAction.SIMULATE]: {
    input: AccountInput & { id: string };
    result: unknown;
  };
  [ThruputUiAction.SELECT_ACCOUNT]: { input: AccountInput; result: null };
  [ThruputUiAction.IMPORT]: {
    input: ThruputImportInput;
    result: { publicKey: string };
  };
  [ThruputUiAction.REVOKE]: { input: { origin: string }; result: null };
  [ThruputUiAction.NETWORK]: {
    input: { network: ThruputNetworkId | string };
    result: null;
  };
  [ThruputUiAction.PROBE_NETWORK]: {
    input: { rpcUrl: string };
    result: { rpcUrl: string; networkHash: string };
  };
  [ThruputUiAction.ADD_NETWORK]: {
    input: {
      name: string;
      rpcUrl: string;
      networkHash: string;
      select: boolean;
    };
    result: ThruputCustomNetwork;
  };
  [ThruputUiAction.EDIT_NETWORK]: {
    input: { network: string; name: string; rpcUrl: string };
    result: null;
  };
  [ThruputUiAction.REMOVE_NETWORK]: {
    input: { network: string };
    result: null;
  };
  [ThruputUiAction.RESET_NETWORK]: { input: NoInput; result: string };
  [ThruputUiAction.OBSERVE]: {
    input: RecordInput;
    result: { committed: boolean; success?: boolean };
  };
  [ThruputUiAction.ACKNOWLEDGE]: {
    input: RecordInput & { confirmRisk: true };
    result: null;
  };
  [ThruputUiAction.PORTFOLIO]: {
    input: AccountInput;
    result: ThruputBalance[];
  };
  [ThruputUiAction.LOOKUP_TOKEN]: {
    input: AccountInput & { token: string };
    /** `tracked`: the token is in the wallet's list for this network. */
    result: ThruputToken & { tracked: boolean };
  };
  [ThruputUiAction.ADD_TOKEN]: {
    input: AccountInput & { token: string };
    result: ThruputToken;
  };
  [ThruputUiAction.REMOVE_TOKEN]: {
    input: AccountInput & { token: string };
    result: null;
  };
  [ThruputUiAction.AIRDROP]: { input: AccountInput; result: { hash: string } };
  [ThruputUiAction.PREPARE_TRANSFER]: {
    input: AccountInput & { token: string; recipient: string; amount: string };
    result: ThruputPreparedTransfer;
  };
  [ThruputUiAction.SEND]: {
    input: AccountInput & { id: string };
    result: { hash: string };
  };
  [ThruputUiAction.HISTORY]: {
    input: AccountInput & {
      networkHash: string;
      cursors?: ThruputHistoryCursors;
    };
    result: ThruputHistoryPage;
  };
}

export type ThruputUiInput<A extends ThruputUiAction> =
  ThruputUiRequests[A]["input"];
export type ThruputUiResult<A extends ThruputUiAction> =
  ThruputUiRequests[A]["result"];

export const THRUPUT_REQUEST_CHANNEL = "thruput-varial:request";
export const THRUPUT_RESPONSE_CHANNEL = "thruput-varial:response";
