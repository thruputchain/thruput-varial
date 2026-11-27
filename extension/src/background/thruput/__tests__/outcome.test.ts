import {
  fromHex0x,
  ThruputError,
  toBase58,
  type CoreThruputClient,
} from "@thruputchain/client";
import { ThruputNetwork } from "thruput/networks";
import { ThruputOutcome } from "thruput/types";

import { observationBlockHeight, submitThruputTransaction } from "../outcome";
import {
  defaultThruputStorage,
  ThruputStore,
  type ThruputStorage,
} from "../storage";
import vectors from "./fixtures/pubkeyAuthVectors.json";

const hash = fromHex0x(`0x${vectors.ed25519.sign.transaction_hash}`);

const nativeError = (raw: unknown, data?: object) =>
  new ThruputError("nativeRpcError", "Backend unavailable", {
    context: {
      code: -32010,
      rpcMessage: "Backend unavailable",
      method: "sendTransaction",
      raw,
      ...(data
        ? {
            kind: "backendDataInvalid",
            data: { kind: "backendDataInvalid", ...data },
          }
        : { kind: "unrecognized" }),
    } as never,
  });

describe("observationBlockHeight", () => {
  it("reads the known commitment when observation stops", () => {
    const error = new ThruputError("transactionOutcomeUnknown", "Stopped", {
      transaction: { hash, outcome: "unknown", reason: "timeout" },
      context: {
        knownCommitment: {
          transactionHash: hash,
          networkHash: new Uint8Array(32),
          blockHeight: 7n,
        },
      },
    });
    expect(observationBlockHeight(error)).toBe("7");
  });

  it("reads the observation in a native RPC error", () => {
    const error = nativeError(
      {},
      { observation: { blockHeight: 8n, transactionHash: hash } },
    );
    expect(observationBlockHeight(error)).toBe("8");
  });

  it("returns nothing for other errors", () => {
    expect(observationBlockHeight(nativeError({}))).toBeUndefined();
    expect(observationBlockHeight(new Error("Disconnected"))).toBeUndefined();
  });
});

describe("submitThruputTransaction", () => {
  it("saves the raw error when the node rejects the submission", async () => {
    const evidence = {
      hash: toBase58(hash),
      networkHash: toBase58(new Uint8Array(32).fill(1)),
      signedTransaction: `0x${vectors.ed25519.sign.signed_transaction_xdr}`,
    };
    let disk: ThruputStorage = {
      ...defaultThruputStorage(),
      outgoing: [
        {
          ...evidence,
          network: ThruputNetwork.FUTURENET,
          account: toBase58(
            fromHex0x(`0x${vectors.ed25519.accounts[0].address}`),
          ),
          createdAt: 1,
          outcome: ThruputOutcome.UNKNOWN,
        },
      ],
    };
    const store = new ThruputStore({
      read: async () => disk,
      write: async (next) => {
        disk = structuredClone(next);
      },
    });
    const raw = { code: -32010, message: "Backend unavailable" };
    const client = {
      sendTransaction: jest.fn(async () => {
        throw nativeError(raw);
      }),
    } as unknown as CoreThruputClient;

    await expect(
      submitThruputTransaction(client, store, evidence),
    ).rejects.toThrow("Backend unavailable");
    expect(JSON.parse(disk.outgoing[0].admission!)).toEqual(raw);
    expect(disk.outgoing[0].outcome).toBe(ThruputOutcome.UNKNOWN);
  });
});
