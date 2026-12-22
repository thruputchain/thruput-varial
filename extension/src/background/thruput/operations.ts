import {
  addressFromBase58,
  addressToStrkey,
  describeSignedOperationRequest,
  fixedFromBase58,
  fromHex0x,
  isThruputError,
  toBase58,
  type ContractAddress,
} from "@thruputchain/client";
import { WalletProviderError } from "@thruputchain/client/provider";
import { networkHash, sha256Hash } from "@thruputchain/protocol";

import { HOG_TOKEN } from "thruput/networks";
import type { ThruputOperationReview } from "thruput/types";

import type { OperationRequest } from "./context";
import type { connectThruput } from "./network";
import {
  createLimits,
  definitionsOf,
  formatTypeName,
  formatValue,
  NAME_CHARS,
} from "./operationFormat";
import type { Snapshot } from "./session";
import { trackedThruputTokens } from "./tokens";

/** A typed operation, as the user reviews it, and the bytes to sign. */
export interface DescribedOperation {
  review: ThruputOperationReview;
  preimage: Uint8Array;
}

/** The chain tip's height. A failed read is a network error. */
export const readChainTip = async (
  client: Awaited<ReturnType<typeof connectThruput>>,
) => {
  try {
    return (
      await client.getChainTip(
        {},
        { signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
      )
    ).blockHeight;
  } catch {
    throw new WalletProviderError(
      4900,
      "The wallet could not read the network. Try again.",
    );
  }
};

/** Names for the addresses that the wallet knows: tokens and its accounts. */
const addressNames = (value: Snapshot) => {
  const names = new Map<string, string>();
  for (const token of trackedThruputTokens(value.data))
    names.set(
      token.address,
      token.address === HOG_TOKEN.address
        ? "Native token"
        : `${token.symbol} token`,
    );
  for (const account of value.vault.accounts)
    names.set(account.address, account.name);
  return names;
};

/**
 * The latest expiry that the wallet signs, in blocks from the chain tip, as in
 * the Thruput Wallet. The site keeps the signature, so a far expiry would let
 * it act much later than the user expects.
 */
export const MAX_OPERATION_EXPIRY_BLOCKS = 1800n;
/** How long the wallet waits for each read from the network. */
const READ_TIMEOUT_MS = 15_000;

/** A typing failure as the error that the site gets. */
const typingError = (error: unknown) => {
  // The request can never succeed: the contract does not type it.
  if (isThruputError(error, "signedOperationUntyped"))
    return new WalletProviderError(
      -32602,
      error.context.reason === "noSpec"
        ? "Signing requires a verifying contract with a readable schema 3 spec."
        : error.message,
    );
  if (isThruputError(error, "contractVerificationFailed"))
    return new WalletProviderError(
      -32602,
      "The verifying contract's spec does not match its code",
    );
  // The node answered in a form that this client cannot read.
  if (isThruputError(error, "rpcValueUnsupported"))
    return new WalletProviderError(
      -32603,
      "The node's answer is not one that this wallet reads",
    );
  return new WalletProviderError(
    4900,
    "The wallet could not read the verifying contract. Try again.",
  );
};

/**
 * Types a `signOperation` request from the verifying contract's on-chain
 * spec, and makes the text that the user reviews. The type comes from the
 * chain, never from the site. Refuses a request that the wallet cannot type,
 * whose expiry has passed or is too far ahead, or that the review cannot show
 * in full.
 */
export const describeThruputOperation = async (
  client: Awaited<ReturnType<typeof connectThruput>>,
  params: OperationRequest["params"],
  value: Snapshot,
): Promise<DescribedOperation> => {
  const verifyingContract = addressFromBase58(params.verifyingContract);
  const blockExpiryHeight = BigInt(params.blockExpiryHeight);
  const described = await describeSignedOperationRequest(
    client,
    {
      // The client reads the wallet's network, so the operation is for it.
      network: networkHash(
        sha256Hash(fixedFromBase58(value.data.networkHash, 32)),
      ),
      verifyingContract,
      blockExpiryHeight,
      nonce: BigInt(params.nonce),
      body: fromHex0x(params.body),
    },
    { signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
  ).catch((error: unknown) => {
    throw typingError(error);
  });
  const blocksLeft = blockExpiryHeight - (await readChainTip(client));
  if (blocksLeft <= 0n)
    throw new WalletProviderError(-32602, "The operation has expired");
  if (blocksLeft > MAX_OPERATION_EXPIRY_BLOCKS)
    throw new WalletProviderError(
      -32602,
      `The operation must expire within ${MAX_OPERATION_EXPIRY_BLOCKS} blocks`,
    );
  const names = addressNames(value);
  const label = (address: ContractAddress) => names.get(toBase58(address));
  // The type's name has its own, small budget, so a long name does not use
  // the request's budget.
  const limits = createLimits();
  const nameLimits = createLimits(NAME_CHARS);
  const review: ThruputOperationReview = {
    verifyingContract: params.verifyingContract,
    ...(label(verifyingContract)
      ? { verifyingContractName: label(verifyingContract) }
      : {}),
    requestType: formatTypeName(described.type, nameLimits),
    request: formatValue(described.request, described.type, {
      limits,
      definitions: definitionsOf(described.spec),
      label,
      address: addressToStrkey,
    }),
    expiryHeight: params.blockExpiryHeight,
    blocksLeft: blocksLeft.toString(),
    nonce: params.nonce,
  };
  if (limits.truncated || nameLimits.truncated)
    throw new WalletProviderError(
      -32602,
      "The wallet cannot show this request in full",
    );
  return { review, preimage: described.preimage };
};
