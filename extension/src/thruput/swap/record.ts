import {
  parseWalletIdentifier,
  parseSignedTransactionHex,
} from "@thruputchain/client/provider";
import {
  deserializeSignedTransaction,
  fromHex0x,
  hashSignedTransaction,
  toHex0x,
  toBase58,
  serializeTransaction,
} from "@thruputchain/client";
import { swapInvocation, processingInvocation } from "./invocations";
import { parseSwapDeployment } from "./deployment";
import { SwapPhase, type SwapRecord, type SwapDeployment } from "./types";

const integer = (value: unknown) =>
  typeof value === "string" && /^(0|[1-9][0-9]{0,77})$/.test(value);
export const validateSwapRecord = (record: SwapRecord) => {
  if (
    !record ||
    typeof record !== "object" ||
    typeof record.id !== "string" ||
    record.id.length !== 36 ||
    !Object.values(SwapPhase).includes(record.phase) ||
    !Number.isSafeInteger(record.createdAt) ||
    !Array.isArray(record.processing) ||
    record.processing.length > 8
  )
    throw new Error("Swap recovery data is damaged");
  const quote = record.quote;
  if (
    !quote ||
    quote.id !== record.id ||
    ![0, 1].includes(quote.inputIndex) ||
    !Number.isSafeInteger(quote.expiresAt) ||
    !Number.isInteger(quote.slippageBps) ||
    quote.slippageBps < 1 ||
    quote.slippageBps > 500
  )
    throw new Error("Swap review data is damaged");
  parseSwapDeployment(quote.deployment);
  parseWalletIdentifier(quote.account);
  for (const value of [
    quote.amountIn,
    quote.amountOut,
    quote.minimumOut,
    quote.allowance,
    quote.allowanceIncrease,
    quote.priceImpactBps,
  ])
    if (!integer(value)) throw new Error("Swap amount is damaged");
  if (
    BigInt(quote.amountIn) <= 0n ||
    BigInt(quote.minimumOut) <= 0n ||
    BigInt(quote.minimumOut) > BigInt(quote.amountOut)
  )
    throw new Error("Swap minimum is damaged");
  for (const tx of [record.enqueue, ...record.processing])
    if (tx) {
      parseWalletIdentifier(tx.hash);
      parseSignedTransactionHex(tx.signedTransaction);
      if (
        (tx.blockHeight !== undefined && !integer(tx.blockHeight)) ||
        (tx.execution !== undefined && typeof tx.execution !== "string")
      )
        throw new Error("Swap observation is damaged");
      const signed = deserializeSignedTransaction(
        fromHex0x(tx.signedTransaction),
      );
      if (
        toBase58(hashSignedTransaction(signed)) !== tx.hash ||
        toBase58(signed.tx.invocation.invoked_address) !== quote.account
      )
        throw new Error("Swap transaction evidence is damaged");
      const invocation =
        tx === record.enqueue
          ? swapInvocation(quote)
          : processingInvocation(quote.account, quote.deployment);
      if (
        toHex0x(serializeTransaction(signed.tx)) !==
        toHex0x(
          serializeTransaction({
            ...signed.tx,
            invocation,
            contracts_to_deploy: [],
          }),
        )
      )
        throw new Error("Swap transaction does not match its recorded intent");
    }
  if (record.requestId !== undefined) parseWalletIdentifier(record.requestId);
  if (record.executionHash !== undefined)
    parseWalletIdentifier(record.executionHash);
  if (
    (record.receiptHeight !== undefined && !integer(record.receiptHeight)) ||
    (record.outputAmount !== undefined && !integer(record.outputAmount)) ||
    (record.diagnostic !== undefined &&
      (typeof record.diagnostic !== "string" ||
        record.diagnostic.length > 1024))
  )
    throw new Error("Swap observation is damaged");
  if (
    [
      SwapPhase.QUEUED,
      SwapPhase.PROCESSING_UNKNOWN,
      SwapPhase.COMPLETED,
    ].includes(record.phase) &&
    (!record.enqueue || !record.requestId || record.receiptHeight === undefined)
  )
    throw new Error("Swap request evidence is missing");
  if (record.phase === SwapPhase.ENQUEUE_UNKNOWN && !record.enqueue)
    throw new Error("Swap transaction evidence is missing");
  if (
    record.phase === SwapPhase.PROCESSING_UNKNOWN &&
    !record.processing.length
  )
    throw new Error("Queue transaction evidence is missing");
  if (
    record.phase === SwapPhase.COMPLETED &&
    (!record.executionHash ||
      record.outputAmount === undefined ||
      BigInt(record.outputAmount) < BigInt(quote.minimumOut))
  )
    throw new Error("Swap completion evidence is missing");
};

export const isSwapTerminal = (record: Pick<SwapRecord, "phase">) =>
  record.phase === SwapPhase.COMPLETED || record.phase === SwapPhase.FAILED;

export const blocksSwap = (
  record: Pick<SwapRecord, "phase"> & { quote: { deployment: SwapDeployment } },
  deployment: SwapDeployment,
) =>
  !isSwapTerminal(record) &&
  record.quote.deployment.networkHash === deployment.networkHash &&
  record.quote.deployment.tokens.some((oldToken) =>
    deployment.tokens.some((token) => token.address === oldToken.address),
  );
