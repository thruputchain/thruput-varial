import {
  ThruputStore,
  defaultThruputStorage,
  parseThruputStorage,
  THRUPUT_STORAGE_KEY,
} from "../storage";
import { toBase58, fromHex0x } from "@thruputchain/client";
import {
  THRUPUT_NETWORKS,
  ThruputNetwork,
  thruputScope,
} from "thruput/networks";
import { ThruputOutcome } from "thruput/types";
import vectors from "./fixtures/pubkeyAuthVectors.json";

describe("Thruput storage transactions", () => {
  it("defaults to Futurenet without interpreting pre-base58 state", () => {
    expect(THRUPUT_STORAGE_KEY).toBe("thruputWallet.v2");
    expect(parseThruputStorage(undefined)).toMatchObject({
      version: 2,
      network: "futurenet",
      networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
      approvals: [],
      outgoing: [],
      tokens: {},
    });
    expect(() =>
      parseThruputStorage({ ...defaultThruputStorage(), version: 1 }),
    ).toThrow("Unsupported");
  });
  it.each([
    ["devnet", "CZM3SKy5miXYqg5WbRA7cTjwG9QJHWdf59tEnwxfCn2A"],
    ["futurenet", "6RgqYi69r94rCG1qKZ5NfCMAxonNAMXbDsFZMgGwgP2J"],
  ])(
    "migrates %s once while preserving historical hashes and evidence",
    async (network, oldHash) => {
      const account = toBase58(
        fromHex0x(`0x${vectors.ed25519.accounts[0].address}`),
      );
      const evidence = {
        hash: toBase58(fromHex0x(`0x${vectors.ed25519.sign.transaction_hash}`)),
        signedTransaction: `0x${vectors.ed25519.sign.signed_transaction_xdr}`,
        account,
        networkHash: oldHash,
      };
      const original = {
        ...defaultThruputStorage(),
        network,
        networkHash: oldHash,
        approvals: [{ ...evidence, origin: "https://app.example" }],
        outgoing: [
          {
            ...evidence,
            network,
            createdAt: 1,
            outcome: ThruputOutcome.UNKNOWN,
          },
        ],
        tokens: {
          [oldHash]: [{ address: account, symbol: "TEST", decimals: 7 }],
        },
        discoveredTokens: {
          [oldHash]: [{ address: account, symbol: "POOL", decimals: 7 }],
        },
        selectedAccounts: { [oldHash]: account },
        airdrops: {
          [thruputScope(oldHash, account)]: {
            nonce: `0x${"1".repeat(32)}`,
            hash: evidence.hash,
          },
        },
      };
      let disk: unknown = structuredClone(original);
      const store = new ThruputStore({
        read: async () => disk,
        write: async (next) => {
          disk = next;
        },
      });
      const migrated = await store.update(() => {});
      expect(migrated).toEqual({
        ...original,
        network: ThruputNetwork.FUTURENET,
        networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
        approvals: [],
        outgoing: [
          { ...original.outgoing[0], network: ThruputNetwork.FUTURENET },
        ],
      });
      expect(await store.update(() => {})).toEqual(migrated);
      expect(original.network).toBe(network);
      expect(() =>
        parseThruputStorage({
          ...original,
          outgoing: [{ ...original.outgoing[0], signedTransaction: "broken" }],
        }),
      ).toThrow();
    },
  );

  it("accepts only a boolean Thruput mode", () => {
    expect(
      parseThruputStorage({ ...defaultThruputStorage(), thruputMode: true })
        .thruputMode,
    ).toBe(true);
    expect(() =>
      parseThruputStorage({ ...defaultThruputStorage(), thruputMode: "on" }),
    ).toThrow("Thruput mode setting is damaged");
  });

  it("moves a Localnet selection to Futurenet in release builds", () => {
    const original = process.env.THRUPUT_LOCAL_RPC_URL;
    process.env.THRUPUT_LOCAL_RPC_URL = "";
    try {
      jest.isolateModules(() => {
        const release = require("../storage");
        const migrated = release.parseThruputStorage({
          ...defaultThruputStorage(),
          network: ThruputNetwork.LOCALNET,
          networkHash: THRUPUT_NETWORKS.localnet.networkHash,
        });
        expect(migrated).toMatchObject({
          network: ThruputNetwork.FUTURENET,
          networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
          approvals: [],
        });
      });
    } finally {
      if (original === undefined) delete process.env.THRUPUT_LOCAL_RPC_URL;
      else process.env.THRUPUT_LOCAL_RPC_URL = original;
    }
  });

  it("preserves an existing Localnet selection", () => {
    const existing = {
      ...defaultThruputStorage(),
      network: ThruputNetwork.LOCALNET,
      networkHash: THRUPUT_NETWORKS.localnet.networkHash,
    };
    expect(parseThruputStorage(existing)).toEqual(existing);
  });
  it("preserves unknown Futurenet hashes for identity verification", () => {
    const existing = {
      ...defaultThruputStorage(),
      networkHash: toBase58(new Uint8Array(32).fill(3)),
    };
    expect(parseThruputStorage(existing)).toEqual(existing);
  });
  it("does not replace committed state after a failed write and recovers the queue", async () => {
    let disk = defaultThruputStorage();
    const write = jest.fn(async (next) => {
      disk = structuredClone(next);
    });
    write.mockRejectedValueOnce(new Error("quota"));
    const store = new ThruputStore({ read: async () => disk, write });
    await expect(
      store.update((next) => {
        next.networkHash = toBase58(new Uint8Array(32).fill(1));
      }),
    ).rejects.toThrow("quota");
    expect((await store.read()).networkHash).toBe(disk.networkHash);
    await store.update((next) => {
      next.networkHash = toBase58(new Uint8Array(32).fill(2));
    });
    expect((await store.read()).networkHash).toBe(
      toBase58(new Uint8Array(32).fill(2)),
    );
  });

  it("serializes concurrent read-modify-write updates", async () => {
    let disk = defaultThruputStorage();
    const store = new ThruputStore({
      read: async () => disk,
      write: async (next) => {
        disk = structuredClone(next);
      },
    });
    await Promise.all([
      store.update((next) => {
        next.airdrops.a = { nonce: `0x${"1".repeat(32)}` };
      }),
      store.update((next) => {
        next.airdrops.b = { nonce: `0x${"2".repeat(32)}` };
      }),
    ]);
    expect(Object.keys((await store.read()).airdrops)).toEqual(["a", "b"]);
  });

  it("does not erase damaged transaction evidence", async () => {
    const write = jest.fn();
    const disk = { ...defaultThruputStorage(), outgoing: [{ hash: "broken" }] };
    const store = new ThruputStore({ read: async () => disk, write });
    await expect(store.update(() => {})).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });
});
