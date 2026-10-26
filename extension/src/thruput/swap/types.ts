import type { ThruputToken } from "../networks";
import { ThruputNetwork } from "../networks";

export const SWAP_EXECUTION_BUDGET = 25_000_000n;
export const QUEUE_EXECUTION_BUDGET = 18_700_000n;

export interface SwapDeployment {
  version: 1;
  network: ThruputNetwork;
  networkHash: string;
  factory: string;
  router: string;
  handler: string;
  driver: string;
  tokens: [ThruputToken, ThruputToken];
}

export interface SwapQuote {
  id: string;
  account: string;
  deployment: SwapDeployment;
  inputIndex: 0 | 1;
  amountIn: string;
  amountOut: string;
  minimumOut: string;
  allowance: string;
  allowanceIncrease: string;
  priceImpactBps: string;
  slippageBps: number;
  expiresAt: number;
}

export enum SwapPhase {
  REVIEWED = "reviewed",
  ENQUEUE_UNKNOWN = "enqueueUnknown",
  QUEUED = "queued",
  PROCESSING_UNKNOWN = "processingUnknown",
  COMPLETED = "completed",
  FAILED = "failed",
}

export interface SwapTransaction {
  hash: string;
  signedTransaction: string;
  blockHeight?: string;
  execution?: string;
}

export interface SwapRecord {
  id: string;
  quote: SwapQuote;
  phase: SwapPhase;
  createdAt: number;
  enqueue?: SwapTransaction;
  processing: SwapTransaction[];
  requestId?: string;
  receiptHeight?: string;
  outputAmount?: string;
  executionHash?: string;
  diagnostic?: string;
}

export interface SwapProgress extends Omit<
  SwapRecord,
  "enqueue" | "processing"
> {
  running: boolean;
  enqueueHash?: string;
  processingHashes: string[];
}

export interface SwapInfo {
  pools: SwapPoolInfo[];
  records: SwapProgress[];
  discoveryError?: string;
}

export interface SwapPoolInfo {
  deployment: SwapDeployment;
  balances: [string, string] | null;
}

export interface SwapPair {
  tokenIn: string;
  tokenOut: string;
}
