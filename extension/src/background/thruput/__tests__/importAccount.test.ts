import { deriveThruputImport } from "../importAccount";
import { thruputAccount } from "thruput/accounts";

// Match native ESM's default import of bip39's CommonJS exports in Babel/Jest.
// The real mnemonic validation, seed generation, and derivation still run.
jest.mock("bip39", () => {
  const actual = jest.requireActual("bip39");
  return { ...actual, default: actual };
});

jest.mock("background/helpers/dataStorageAccess", () => ({
  dataStorageAccess: jest.fn(),
  browserLocalStorage: {},
}));
jest.mock("background/store", () => ({ buildStore: jest.fn() }));
jest.mock("background/messageListener/handlers/importAccount", () => ({
  importAccount: jest.fn(),
}));

const phrase =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

describe("explicit prototype recovery", () => {
  it("recovers the prototype's public key and its key-hash pubkey-account address", () => {
    const { key, importSource } = deriveThruputImport({
      kind: "thruput-prototype-v1",
      mnemonic: phrase,
      index: 0,
    });
    const account = thruputAccount(key.publicKey(), "Fixture");
    expect(account.publicKey).toBe(
      "CNvtuMMzg4xsHrFqyQS4JbPJQAKqsjvfnvcCcwXsPBBH",
    );
    expect(account.address).toBe(
      "3Q2Y8gJkxitGptHrMyT6ZpKjgpR7kAn7xN7Abe2jHTSQ",
    );
    expect(importSource).toEqual({
      kind: "thruput-prototype-v1",
      derivationPath: "m/44'/1'/0'",
    });
  });

  it("rejects invalid phrases and indexes", () => {
    expect(() =>
      deriveThruputImport({
        kind: "thruput-prototype-v1",
        mnemonic: "invalid",
        index: 0,
      }),
    ).toThrow();
    for (const index of [-1, 0.5, 0x80000000, NaN])
      expect(() =>
        deriveThruputImport({
          kind: "thruput-prototype-v1",
          mnemonic: phrase,
          index,
        }),
      ).toThrow();
  });

  it("imports exactly 32 bytes and does not infer a derivation path for raw seeds", () => {
    const { key, importSource } = deriveThruputImport({
      kind: "thruput-seed-v1",
      seed: `0x${"01".repeat(32)}`,
    });
    expect(key.rawPublicKey()).toHaveLength(32);
    expect(importSource).toEqual({ kind: "thruput-seed-v1" });
    expect(() =>
      deriveThruputImport({ kind: "thruput-seed-v1", seed: "01" }),
    ).toThrow();
  });
});
