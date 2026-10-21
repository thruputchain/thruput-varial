import {
  ThruputStore,
  defaultThruputStorage,
  parseThruputStorage,
  THRUPUT_STORAGE_KEY,
} from "../storage";
import { toBase58 } from "@thruputchain/client";

describe("Thruput storage transactions", () => {
  it("starts a fresh localnet namespace without interpreting pre-base58 state", () => {
    expect(THRUPUT_STORAGE_KEY).toBe("thruputWallet.v2");
    expect(parseThruputStorage(undefined)).toMatchObject({
      version: 2,
      network: "localnet",
      networkHash: "1".repeat(32),
      approvals: [],
      outgoing: [],
      tokens: {},
    });
    expect(() =>
      parseThruputStorage({ ...defaultThruputStorage(), version: 1 }),
    ).toThrow("Unsupported");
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
