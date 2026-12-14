import {
  addressFromBase58,
  addressToStrkey,
  describeSignedOperationRequest,
  fixedFromBase58,
  fromHex0x,
  isThruputError,
  toBase58,
  type ContractAddress,
  type SignedOperationDescription,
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

/** A typing failure as the error that the site gets. */
const toProviderError = (error: unknown) => {
  // The request can never succeed: the contract does not type it.
  if (isThruputError(error, "signedOperationUntyped"))
    return new WalletProviderError(-32602, error.message);
  if (isThruputError(error, "contractVerificationFailed"))
    return new WalletProviderError(
      -32602,
      "The verifying contract's spec does not match its code",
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
 * that has expired, or that the review cannot show in full.
 */
export const describeThruputOperation = async (
  client: Awaited<ReturnType<typeof connectThruput>>,
  params: OperationRequest["params"],
  value: Snapshot,
): Promise<DescribedOperation> => {
  const verifyingContract = addressFromBase58(params.verifyingContract);
  const blockExpiryHeight = BigInt(params.blockExpiryHeight);
  let described: SignedOperationDescription;
  let tip: bigint;
  try {
    [described, { blockHeight: tip }] = await Promise.all([
      describeSignedOperationRequest(client, {
        // The client reads the wallet's network, so the operation is for it.
        network: networkHash(
          sha256Hash(fixedFromBase58(value.data.networkHash, 32)),
        ),
        verifyingContract,
        blockExpiryHeight,
        nonce: BigInt(params.nonce),
        body: fromHex0x(params.body),
      }),
      client.getChainTip({}),
    ]);
  } catch (error) {
    throw toProviderError(error);
  }
  if (blockExpiryHeight <= tip)
    throw new WalletProviderError(-32602, "The operation has expired");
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
    nonce: params.nonce,
  };
  if (limits.truncated || nameLimits.truncated)
    throw new WalletProviderError(
      -32602,
      "The wallet cannot show this request in full",
    );
  return { review, preimage: described.preimage };
};
