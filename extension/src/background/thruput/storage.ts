import {
  parseWalletIdentifier,
  parseWalletNetworkHash,
  parseSignedTransactionHex,
} from "@thruputchain/client/provider";
import {
  IS_LOCALNET_AVAILABLE,
  ThruputNetwork,
  THRUPUT_NETWORKS,
  type ThruputNetworkSelection,
  type ThruputToken,
} from "thruput/networks";
import {
  ThruputOutcome,
  type ThruputApproval,
  type ThruputOutgoing,
} from "thruput/types";
import type { ThruputFunding } from "./funding";

export const THRUPUT_STORAGE_KEY = "thruputWallet.v2";

export interface ThruputStorage extends ThruputNetworkSelection {
  version: 2;
  tokens: Record<string, ThruputToken[]>;
  approvals: ThruputApproval[];
  outgoing: ThruputOutgoing[];
  airdrops: Record<string, ThruputFunding>;
  selectedAccounts?: Record<string, string>;
  /** Absent or false: the wallet opens on Stellar. */
  thruputMode?: boolean;
}

export const defaultThruputStorage = (): ThruputStorage => ({
  version: 2,
  network: ThruputNetwork.FUTURENET,
  networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
  tokens: {},
  approvals: [],
  outgoing: [],
  airdrops: {},
  selectedAccounts: {},
});

/** Corrupt recovery data is preserved on disk and blocks mutation. */
export const parseThruputStorage = (input: unknown): ThruputStorage => {
  if (input === undefined) return defaultThruputStorage();
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Thruput storage is damaged");
  }
  const data = input as ThruputStorage;
  if (
    data.version !== 2 ||
    (!Object.values(ThruputNetwork).includes(data.network) &&
      (data.network as string) !== "devnet") ||
    !Array.isArray(data.approvals) ||
    !Array.isArray(data.outgoing) ||
    !data.tokens ||
    typeof data.tokens !== "object" ||
    Array.isArray(data.tokens) ||
    !data.airdrops ||
    typeof data.airdrops !== "object" ||
    Array.isArray(data.airdrops)
  ) {
    throw new Error("Unsupported or damaged Thruput storage");
  }
  parseWalletNetworkHash(data.networkHash);
  if (data.thruputMode !== undefined && typeof data.thruputMode !== "boolean")
    throw new Error("Thruput mode setting is damaged");
  if (data.selectedAccounts !== undefined) {
    if (
      !data.selectedAccounts ||
      typeof data.selectedAccounts !== "object" ||
      Array.isArray(data.selectedAccounts)
    )
      throw new Error("Thruput account selection is damaged");
    for (const [network, account] of Object.entries(data.selectedAccounts)) {
      parseWalletNetworkHash(network);
      parseWalletIdentifier(account);
    }
  }
  for (const [network, tokens] of Object.entries(data.tokens)) {
    parseWalletNetworkHash(network);
    if (!Array.isArray(tokens))
      throw new Error("Thruput token storage is damaged");
    for (const token of tokens) {
      parseWalletIdentifier(token.address);
      if (
        typeof token.symbol !== "string" ||
        token.symbol.length > 32 ||
        !Number.isInteger(token.decimals) ||
        token.decimals < 0 ||
        token.decimals > 38
      )
        throw new Error("Thruput token metadata is damaged");
    }
  }
  for (const item of data.outgoing) {
    parseWalletIdentifier(item.hash);
    parseSignedTransactionHex(item.signedTransaction);
    parseWalletIdentifier(item.account);
    parseWalletNetworkHash(item.networkHash);
    if (
      (!Object.values(ThruputNetwork).includes(item.network) &&
        (item.network as string) !== "devnet") ||
      !Object.values(ThruputOutcome).includes(item.outcome) ||
      !Number.isSafeInteger(item.createdAt) ||
      item.createdAt < 0 ||
      (item.blockHeight !== undefined &&
        (typeof item.blockHeight !== "string" ||
          !/^(0|[1-9][0-9]*)$/.test(item.blockHeight))) ||
      (item.admission !== undefined && typeof item.admission !== "string") ||
      (item.execution !== undefined && typeof item.execution !== "string") ||
      (item.diagnostic !== undefined && typeof item.diagnostic !== "string")
    )
      throw new Error("Thruput recovery data is damaged");
  }
  for (const approval of data.approvals) {
    parseWalletIdentifier(approval.hash);
    parseWalletIdentifier(approval.account);
    parseWalletNetworkHash(approval.networkHash);
    parseSignedTransactionHex(approval.signedTransaction);
    if (typeof approval.origin !== "string")
      throw new Error("Invalid approval origin");
  }
  for (const attempt of Object.values(data.airdrops)) {
    if (
      !attempt ||
      typeof attempt.nonce !== "string" ||
      !/^0x[0-9a-f]{32}$/.test(attempt.nonce)
    ) {
      throw new Error("Thruput funding recovery data is damaged");
    }
    if (attempt.hash !== undefined) parseWalletIdentifier(attempt.hash);
    if (
      attempt.blockHeight !== undefined &&
      !/^(0|[1-9][0-9]*)$/.test(attempt.blockHeight)
    )
      throw new Error("Thruput funding recovery data is damaged");
    if (attempt.response !== undefined && typeof attempt.response !== "string")
      throw new Error("Thruput funding recovery data is damaged");
  }
  const migrated = structuredClone(data);
  // Swap records and pool-discovered tokens came from the removed swap feature.
  const legacy = migrated as ThruputStorage & Record<string, unknown>;
  delete legacy.swaps;
  delete legacy.discoveredTokens;
  if (
    (migrated.network as string) === "devnet" ||
    (migrated.network === ThruputNetwork.LOCALNET && !IS_LOCALNET_AVAILABLE) ||
    (migrated.network === ThruputNetwork.FUTURENET &&
      migrated.networkHash === "6RgqYi69r94rCG1qKZ5NfCMAxonNAMXbDsFZMgGwgP2J")
  ) {
    migrated.network = ThruputNetwork.FUTURENET;
    migrated.networkHash = THRUPUT_NETWORKS.futurenet.networkHash;
    migrated.approvals = [];
  }
  // Rename historical records without moving their signed bytes or evidence
  // onto the new chain. Hash-scoped assets and funding attempts stay untouched.
  for (const item of migrated.outgoing) {
    if ((item.network as string) === "devnet")
      item.network = ThruputNetwork.FUTURENET;
  }
  return migrated;
};

export interface ThruputStorageBackend {
  read(): Promise<unknown>;
  write(value: ThruputStorage): Promise<void>;
}

/** One serialized copy-on-write stream; failed persistence never publishes state. */
export class ThruputStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly backend: ThruputStorageBackend) {}

  async read(): Promise<ThruputStorage> {
    await this.tail;
    return parseThruputStorage(await this.backend.read());
  }

  update(change: (next: ThruputStorage) => void): Promise<ThruputStorage> {
    const result = this.tail.then(async () => {
      const next = parseThruputStorage(await this.backend.read());
      change(next);
      parseThruputStorage(next);
      await this.backend.write(next);
      return structuredClone(next);
    });
    this.tail = result.catch(() => undefined);
    return result;
  }
}
