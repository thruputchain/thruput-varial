import { toBase58, fromHex0x, toHex0x } from "@thruputchain/client";
import { parseTransactionHex } from "@thruputchain/client/provider";
import { ThruputNetwork } from "thruput/networks";
import { requireThruputCompatibility, simulateThruput } from "../network";
import vectors from "./fixtures/pubkeyAuthVectors.json";

const requests: { method: string; params?: unknown[] }[] = [];
jest.mock("@thruputchain/client", () => ({
  ...jest.requireActual("@thruputchain/client"),
  HttpTransport: class {
    request(method: string, params?: unknown[]) {
      requests.push({ method, params });
      switch (method) {
        case "groundhog_version":
          return Promise.resolve({
            wireFormat: "13.0.0",
            implementation: "fixture",
          });
        case "groundhog_networkInfo":
          return Promise.resolve({ networkHash: "1".repeat(32) });
        case "groundhog_view":
          return Promise.resolve({
            output: { result: "return", returnData: "0x" },
            events: [],
            height: "1",
            gasUsed: "0",
          });
        default:
          return Promise.reject(new Error(`Unexpected ${method}`));
      }
    }
  },
}));

describe("Thruput RPC compatibility", () => {
  it.each(["13.0.0", "13.1.0"])(
    "accepts the qualified compatible wire family %s",
    async (wireFormat) => {
      const getVersion = jest.fn(async () => ({
        wireFormat,
        implementation: "fixture",
        platformVersion: null,
        commitHash: null,
        releaseVersion: null,
        bundleManifestDigest: null,
      }));
      await expect(
        requireThruputCompatibility({ getVersion }),
      ).resolves.toBeUndefined();
    },
  );
  it.each(["5.2.0", "11.1.0", "12.1.0", "14.0.0", "unknown"])(
    "rejects incompatible or unknown wire format %s",
    async (wireFormat) => {
      const getVersion = jest.fn(async () => ({
        wireFormat,
        implementation: "fixture",
        platformVersion: null,
        commitHash: null,
        releaseVersion: null,
        bundleManifestDigest: null,
      }));
      await expect(
        requireThruputCompatibility({ getVersion }),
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
    const view = requests.find((r) => r.method === "groundhog_view");
    expect(view?.params).toEqual([
      expect.objectContaining({
        contract: toBase58(transaction.invocation.invoked_address),
        entrypoint: toHex0x(transaction.invocation.entrypoint),
        calldata: toHex0x(transaction.invocation.calldata),
        gasLimit: transaction.invocation.gas_limit.toString(),
        authClaim: {
          kind: "pubkeySignature",
          pubkeyHash: toBase58(
            fromHex0x(`0x${vectors.ed25519.public_key_hash}`),
          ),
          nonce: "0",
        },
      }),
    ]);
  });
});
