import {
  toBase58,
  fromHex0x,
  toHex0x,
  NativeRpcErrorCode,
  ThruputError,
} from "@thruputchain/client";
import { parseTransactionHex } from "@thruputchain/client/provider";
import { ThruputNetwork, THRUPUT_NETWORKS } from "thruput/networks";
import {
  requireThruputCompatibility,
  simulateThruput,
  waitForThruputRead,
  connectThruput,
  clearVerifiedThruputClients,
} from "../network";
import vectors from "./fixtures/pubkeyAuthVectors.json";

const requests: { method: string; params?: unknown }[] = [];
let mockNetworkHash = "1".repeat(32);
beforeEach(() => {
  mockNetworkHash = "1".repeat(32);
  requests.length = 0;
  clearVerifiedThruputClients();
});
jest.mock("@thruputchain/client", () => ({
  ...jest.requireActual("@thruputchain/client"),
  HttpTransport: class
    extends jest.requireActual("@thruputchain/client").MockTransport
  {
    request(method: string, params?: unknown) {
      requests.push({ method, params });
      switch (method) {
        case "getNetworkInfo":
          return Promise.resolve({ networkHash: mockNetworkHash });
        case "simulateInvocation":
          return Promise.resolve({
            output: { result: "return", returnData: "0x" },
            events: [],
            stateBlockHeight: "1",
            gasUsed: "0",
          });
        default:
          return super.request(method, params);
      }
    }
  },
}));

describe("Thruput RPC compatibility", () => {
  it.each(Object.values(ThruputNetwork))(
    "checks the pinned identity for %s",
    async (network) => {
      const selection = {
        network,
        networkHash: THRUPUT_NETWORKS[network].networkHash,
      };
      mockNetworkHash = selection.networkHash;
      await expect(connectThruput(selection)).resolves.toBeDefined();
      mockNetworkHash = toBase58(new Uint8Array(32).fill(9));
      clearVerifiedThruputClients();
      await expect(connectThruput(selection)).rejects.toMatchObject({
        code: 4901,
      });
    },
  );
  it("reuses a verified client for a short time, then verifies again", async () => {
    const selection = {
      network: ThruputNetwork.LOCALNET,
      networkHash: mockNetworkHash,
    };
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      const first = await connectThruput(selection);
      const requestsAfterFirst = requests.length;
      expect(await connectThruput(selection)).toBe(first);
      expect(requests).toHaveLength(requestsAfterFirst);
      // A reset is found when the cached client expires.
      mockNetworkHash = toBase58(new Uint8Array(32).fill(9));
      now.mockReturnValue(1_000_000 + 30_001);
      await expect(connectThruput(selection)).rejects.toMatchObject({
        code: 4901,
      });
      expect(requests.length).toBeGreaterThan(requestsAfterFirst);
    } finally {
      now.mockRestore();
    }
  });
  it("does not keep a client that failed verification", async () => {
    const selection = {
      network: ThruputNetwork.LOCALNET,
      networkHash: "1".repeat(32),
    };
    mockNetworkHash = toBase58(new Uint8Array(32).fill(9));
    await expect(connectThruput(selection)).rejects.toMatchObject({
      code: 4901,
    });
    mockNetworkHash = "1".repeat(32);
    await expect(connectThruput(selection)).resolves.toBeDefined();
  });
  it("retries a stale snapshot but propagates other read failures", async () => {
    const read = jest.fn(async () => "fresh");
    read.mockRejectedValueOnce(
      new ThruputError("nativeRpcError", "Snapshot behind", {
        context: {
          code: NativeRpcErrorCode.StateHeightUnavailable,
          rpcMessage: "Snapshot behind",
          method: "simulateInvocations",
          raw: {},
          kind: "stateHeightUnavailable",
          data: {
            kind: "stateHeightUnavailable",
            requestedStateBlockHeight: 2n,
            observedStateBlockHeight: 1n,
          },
        },
      }),
    );
    await expect(waitForThruputRead(read)).resolves.toBe("fresh");
    expect(read).toHaveBeenCalledTimes(2);
    read.mockClear().mockRejectedValue(new Error("Disconnected"));
    await expect(waitForThruputRead(read)).rejects.toThrow("Disconnected");
    expect(read).toHaveBeenCalledTimes(1);
  });
  it.each(["14.9.0", "14.9.1", "14.10.0"])(
    "accepts the qualified compatible wire family %s",
    async (wireFormat) => {
      const getVersionInfo = jest.fn(async () => ({
        wireFormat,
        implementation: "fixture",
        supportedMethods: [],
      }));
      await expect(
        requireThruputCompatibility({ getVersionInfo }),
      ).resolves.toBeUndefined();
    },
  );
  it.each(["13.0.0", "14.7.0", "14.8.99", "14.9.0-rc.1", "15.0.0", "unknown"])(
    "rejects incompatible or unknown wire format %s",
    async (wireFormat) => {
      const getVersionInfo = jest.fn(async () => ({
        wireFormat,
        implementation: "fixture",
        supportedMethods: [],
      }));
      await expect(
        requireThruputCompatibility({ getVersionInfo }),
      ).rejects.toMatchObject({ code: 4200 });
    },
  );

  it("simulates with the transaction's key-hash claim and no key or signature", async () => {
    const transaction = parseTransactionHex(
      `0x${vectors.ed25519.sign.transaction_xdr}`,
    );
    await simulateThruput(
      { network: ThruputNetwork.LOCALNET, networkHash: "1".repeat(32) },
      transaction,
    );
    const view = requests.find((r) => r.method === "simulateInvocation");
    expect(view?.params).toEqual(
      expect.objectContaining({
        address: toBase58(transaction.invocation.invoked_address),
        entrypoint: toHex0x(transaction.invocation.entrypoint),
        calldata: toHex0x(transaction.invocation.calldata),
        gasLimit: transaction.invocation.gas_limit.toString(),
        assumedAuth: {
          kind: "pubkeySignature",
          pubkeyHash: toBase58(
            fromHex0x(`0x${vectors.ed25519.public_key_hash}`),
          ),
          accountNonce: "0",
        },
      }),
    );
  });
});
