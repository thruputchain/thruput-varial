import {
  addressFromBase58,
  fromHex0x,
  hashFromBase58,
  toBase58,
  toHex0x,
  NativeRpcError,
  TransactionReceiptObservationError,
  type ThruputClient,
} from "@thruputchain/client";
import { thruputScope } from "thruput/networks";
import { ThruputOutcome } from "thruput/types";
import { encodeEvidence, receiptOutcome } from "./outcome";
import type { ThruputStore } from "./storage";

export interface ThruputFunding {
  nonce: string;
  hash?: string;
  blockHeight?: string;
  response?: string;
}

// A saved attempt is observed, never issued again, including after worker restart.
export const fundThruputAccount = async (
  store: ThruputStore,
  client: ThruputClient,
  networkHash: string,
  account: string,
) => {
  const scope = thruputScope(networkHash, account);
  client.requireMethods(["faucet_requestAirdrop"]);
  let start = false;
  const saved = await store.update((next) => {
    if (!next.airdrops[scope]) {
      next.airdrops[scope] = {
        nonce: toHex0x(crypto.getRandomValues(new Uint8Array(16))),
      };
      start = true;
    }
  });
  let attempt = saved.airdrops[scope];
  if (start) {
    const response = await client
      .requestAirdropAttempt({
        recipient: addressFromBase58(account),
        clientNonce: fromHex0x(attempt.nonce),
      })
      .catch(async (error: unknown) => {
        if (error instanceof NativeRpcError) {
          await store.update((next) => {
            const current = next.airdrops[scope];
            current.response = encodeEvidence(error.raw);
            if (error.decoded.classification === "known") {
              const data = error.decoded.data;
              if ("transactionHash" in data && data.transactionHash)
                current.hash = toBase58(data.transactionHash);
              if ("receipt" in data && data.receipt)
                current.blockHeight = data.receipt.blockHeight.toString();
            }
          });
        }
        throw error;
      });
    const updated = await store.update((next) => {
      const current = next.airdrops[scope];
      current.response = encodeEvidence(response);
      if ("attemptStatus" in response) {
        if (response.transactionHash)
          current.hash = toBase58(response.transactionHash);
        if (response.attemptStatus === "succeeded")
          current.blockHeight = response.blockHeight.toString();
      }
    });
    attempt = updated.airdrops[scope];
    if (
      "attemptStatus" in response &&
      response.attemptStatus === "succeeded" &&
      "result" in response.execution &&
      response.execution.result === "return"
    ) {
      await store.update((next) => {
        if (next.airdrops[scope]?.nonce === attempt.nonce)
          delete next.airdrops[scope];
      });
      return { hash: toBase58(response.transactionHash) };
    }
  }
  if (!attempt.hash)
    throw new Error(
      "Funding outcome is unknown. The request will not be repeated.",
    );
  const receipt = await client
    .waitForTransactionReceipt(hashFromBase58(attempt.hash), {
      expectedNetworkHash: hashFromBase58(networkHash),
      timeoutMs: 15000,
    })
    .catch(async (error: unknown) => {
      if (
        error instanceof TransactionReceiptObservationError &&
        error.knownCommitment
      ) {
        const height = error.knownCommitment.blockHeight.toString();
        await store.update((next) => {
          if (next.airdrops[scope]?.nonce === attempt.nonce)
            next.airdrops[scope].blockHeight = height;
        });
      }
      throw error;
    });
  await store.update((next) => {
    const current = next.airdrops[scope];
    if (current?.nonce === attempt.nonce) {
      current.blockHeight = receipt.blockHeight.toString();
      current.response = encodeEvidence(receipt);
    }
  });
  const outcome = receiptOutcome(receipt);
  if (outcome === ThruputOutcome.UNKNOWN)
    throw new Error(
      "Funding execution is unknown. Check the original transaction again.",
    );
  if (outcome === ThruputOutcome.FAILED)
    throw new Error("Funding committed but execution failed");
  await store.update((next) => {
    if (next.airdrops[scope]?.nonce === attempt.nonce)
      delete next.airdrops[scope];
  });
  return { hash: attempt.hash };
};
