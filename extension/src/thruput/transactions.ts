import {
  describeDefaultWalletRequests,
  toBase58,
  toHex0x,
  formatUnits,
  type Transaction,
  type WalletMint,
  type WalletTokenRef,
} from "@thruputchain/client";
import { DefaultWallet, ERC20 } from "@thruputchain/client/contracts";
import { deriveContractAddress } from "@thruputchain/client/contract";
import {
  assertWalletTransaction,
  parseTransactionHex,
  WalletProviderError,
  type WalletAccount,
} from "@thruputchain/client/provider";
import {
  codec,
  serialize,
  sha256Hash,
  type AuthTokenNode,
} from "@thruputchain/protocol";
import { toProviderAccount } from "./accounts";
import type { ThruputToken } from "./networks";

/**
 * An auth token that a call gets. `grant` and `call` count from 1, as the
 * review shows them. The runtime, not the wallet, checks that it exists.
 */
export type ThruputTokenReview =
  | { kind: "minted"; grant: string }
  | { kind: "returned"; call: string; index: string };

/**
 * A grant that the wallet mints for the account. `consumer` is the contract
 * that can use it, in base58. It is null when the wallet cannot read the
 * grant: `payload` then holds the grant's raw bytes.
 */
export interface ThruputGrantReview {
  consumer: string | null;
  payload: string;
  children: ThruputGrantReview[];
}

export interface ThruputCallReview {
  target: string;
  entrypoint: string;
  gasLimit: string;
  calldata: string;
  tokens: ThruputTokenReview[];
  transfer?: {
    recipient: string;
    rawAmount: string;
    symbol?: string;
    displayAmount?: string;
  };
}

export interface ThruputTransactionReview {
  root: string;
  method: "execute" | "deploy";
  gasLimit: string;
  expiryHeight: string;
  nonce: string;
  calls: ThruputCallReview[];
  /** Grants that the wallet mints before the first call, in order. */
  grants: ThruputGrantReview[];
  deployment?: {
    contractHash: string;
    nonce: string;
    rawFunding: string;
  };
  attachedContracts: string[];
}

export const describeThruputAmounts = (
  review: ThruputTransactionReview,
  tokens: ThruputToken[],
): ThruputTransactionReview => ({
  ...review,
  calls: review.calls.map((call) => {
    const token = tokens.find((item) => item.address === call.target);
    return call.transfer && token
      ? {
          ...call,
          transfer: {
            ...call.transfer,
            symbol: token.symbol,
            displayAmount: formatUnits(
              BigInt(call.transfer.rawAmount),
              token.decimals,
            ),
          },
        }
      : call;
  }),
});

const sameBytes = (a: Uint8Array, b: Uint8Array) => toHex0x(a) === toHex0x(b);

/**
 * The most grant nodes that a review shows, counted over every grant tree, as
 * in the Thruput Wallet. A transaction with more is refused, not cut short.
 */
export const MAX_REVIEW_GRANTS = 32;

/**
 * Whether the grants have more than `MAX_REVIEW_GRANTS` nodes. It stops at the
 * limit, so a large grant tree costs little to check.
 */
const hasTooManyGrants = (mints: WalletMint[]) => {
  const stack = mints.map((mint) =>
    mint.kind === "decoded" ? mint.node : undefined,
  );
  for (let count = 0; stack.length; count++) {
    if (count === MAX_REVIEW_GRANTS) return true;
    stack.push(...(stack.pop()?.child_nodes ?? []));
  }
  return false;
};

const grantReview = (node: AuthTokenNode): ThruputGrantReview => ({
  consumer: toBase58(node.consumer_address),
  payload: toHex0x(node.payload),
  children: node.child_nodes.map(grantReview),
});

const mintReview = (mint: WalletMint): ThruputGrantReview =>
  mint.kind === "decoded"
    ? grantReview(mint.node)
    : { consumer: null, payload: toHex0x(mint.bytes), children: [] };

const tokenReview = (token: WalletTokenRef): ThruputTokenReview =>
  token.case === "Minted"
    ? { kind: "minted", grant: (token.value[0] + 1n).toString() }
    : {
        kind: "returned",
        call: (token.value.call + 1n).toString(),
        index: (token.value.index + 1n).toString(),
      };

const callReview = (
  call: {
    target: Uint8Array;
    entrypoint: Uint8Array;
    gas_limit: bigint;
    calldata: Uint8Array;
  },
  tokens: readonly WalletTokenRef[] = [],
): ThruputCallReview => {
  const transfer = sameBytes(call.entrypoint, ERC20.v0_1.transfer.entrypoint)
    ? ERC20.v0_1.transfer.decodeArgs(call.calldata)
    : undefined;
  return {
    target: toBase58(call.target),
    entrypoint: toHex0x(call.entrypoint),
    gasLimit: call.gas_limit.toString(),
    calldata: toHex0x(call.calldata),
    tokens: tokens.map(tokenReview),
    ...(transfer
      ? {
          transfer: {
            recipient: toBase58(transfer.receiver),
            rawAmount: transfer.amount.toString(),
          },
        }
      : {}),
  };
};

/** Decoding describes an ABI interpretation, never the target's legitimacy. */
export const inspectThruputTransaction = (
  bytes: string,
  account: WalletAccount,
): { transaction: Transaction; review: ThruputTransactionReview } => {
  const transaction = parseTransactionHex(bytes);
  assertWalletTransaction(transaction, toProviderAccount(account));
  const root = transaction.invocation;
  const common = {
    root: toBase58(root.invoked_address),
    gasLimit: root.gas_limit.toString(),
    expiryHeight: transaction.uniquifier.block_expiry_height.toString(),
    nonce: transaction.uniquifier.nonce.toString(),
    attachedContracts: transaction.contracts_to_deploy.map((contract) =>
      toHex0x(serialize(contract, codec.Contract)),
    ),
  };
  if (sameBytes(root.entrypoint, DefaultWallet.v0_1.execute.entrypoint)) {
    const { mints, calls } = describeDefaultWalletRequests(root)!;
    if (!calls.length || calls.length > 16) {
      throw new WalletProviderError(-32602, "Expected 1 to 16 wallet calls");
    }
    // Every grant must show, so refuse a transaction that has too many.
    if (hasTooManyGrants(mints))
      throw new WalletProviderError(
        -32602,
        `The wallet shows at most ${MAX_REVIEW_GRANTS} grants. Split the transaction.`,
      );
    return {
      transaction,
      review: {
        ...common,
        method: "execute",
        grants: mints.map(mintReview),
        calls: calls.map(({ invocation, tokens }) =>
          callReview(
            { ...invocation, target: invocation.invoked_address },
            tokens,
          ),
        ),
      },
    };
  }
  if (sameBytes(root.entrypoint, DefaultWallet.v0_1.deploy.entrypoint)) {
    const deployment = DefaultWallet.v0_1.deploy.decodeArgs(root.calldata);
    return {
      transaction,
      review: {
        ...common,
        method: "deploy",
        grants: [],
        deployment: {
          contractHash: toBase58(deployment.contractHash),
          nonce: toBase58(deployment.nonce),
          rawFunding: deployment.amount.toString(),
        },
        calls: deployment.initializer
          ? [
              callReview({
                ...deployment.initializer,
                target: deriveContractAddress(
                  root.invoked_address,
                  sha256Hash(deployment.nonce),
                  sha256Hash(deployment.contractHash),
                ),
              }),
            ]
          : [],
      },
    };
  }
  throw new WalletProviderError(4200, "Unsupported Thruput wallet entrypoint");
};
