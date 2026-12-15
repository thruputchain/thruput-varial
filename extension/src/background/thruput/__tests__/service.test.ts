import { randomUUID, webcrypto } from "node:crypto";
import { waitFor } from "@testing-library/dom";
import { Keypair } from "stellar-sdk";
import {
  createPubkeyAccount,
  createTransaction,
  defaultWalletAdapter,
  Ed25519Signer,
  serializeSignedTransaction,
  serializeTransaction,
  signTransaction,
  hashSignedTransaction,
  toHex0x,
  toBase58,
  deserializeSignedTransaction,
} from "@thruputchain/client";
import { DefaultWallet, ERC20 } from "@thruputchain/client/contracts";
import {
  authTokenPayload,
  blockHeight,
  codec,
  gasAmount,
  networkHash,
  serialize,
  sha256Hash,
  type AuthTokenNode,
} from "@thruputchain/protocol";
import {
  EXTERNAL_SERVICE_TYPES,
  SERVICE_TYPES,
} from "@shared/constants/services";
import { thruputAccount } from "thruput/accounts";
import {
  ThruputOutcome,
  ThruputUiAction,
  type ThruputState,
} from "thruput/types";
import { HOG_TOKEN, THRUPUT_NETWORKS, ThruputNetwork } from "thruput/networks";
import {
  THRUPUT_STORAGE_KEY,
  defaultThruputStorage,
  type ThruputStorage,
} from "../storage";
import type { ThruputSender } from "../policy";

const seed = new Uint8Array(32).fill(8);
const signingAccount = createPubkeyAccount({
  signer: new Ed25519Signer(seed),
});
const account = thruputAccount(
  Keypair.fromRawEd25519Seed(Buffer.from(seed)).publicKey(),
  "Fixture",
);
const pageSender = {
  id: "fixture",
  url: "https://app.example/",
  origin: "https://app.example",
  documentId: "document-1",
  frameId: 0,
  tab: { id: 1 },
} as ThruputSender;
const uiSender = {
  id: "fixture",
  url: "chrome-extension://fixture/index.html#/thruput",
  tab: { id: 99 },
} as ThruputSender;

let disk: ThruputStorage;
let sessionData: Record<string, unknown>;
let handle: typeof import("../service").handleThruputMessage;
let browser: typeof import("webextension-polyfill");
let signer: jest.Mock;
let operationSigner: jest.Mock;
let describeOperation: jest.Mock;
let send: jest.Mock;
let failedWrite: (next: ThruputStorage) => boolean;

const call = (
  action: ThruputUiAction,
  fields: Record<string, unknown> = {},
  sender = uiSender,
) => handle({ type: SERVICE_TYPES.THRUPUT_UI, action, ...fields }, sender);
const request = (value: unknown, id = randomUUID(), sender = pageSender) => ({
  id,
  response: handle(
    { type: EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER, request: value, id },
    sender,
  ),
});
const approvalId = async () => {
  await waitFor(() => expect(browser.windows.create).toHaveBeenCalled());
  const url = (browser.windows.create as jest.Mock).mock.calls.at(-1)[0]
    .url as string;
  return new URLSearchParams(url.split("?")[1]).get("approval")!;
};

beforeEach(() => {
  jest.resetModules();
  disk = defaultThruputStorage();
  sessionData = {};
  Object.defineProperty(crypto, "subtle", {
    value: webcrypto.subtle,
    configurable: true,
  });
  failedWrite = () => false;
  Object.defineProperty(crypto, "randomUUID", {
    value: randomUUID,
    configurable: true,
  });
  jest.doMock("webextension-polyfill", () => ({
    runtime: {
      id: "fixture",
      getURL: (path: string) => `chrome-extension://fixture/${path}`,
    },
    storage: {
      local: {
        get: jest.fn(async () => ({
          [THRUPUT_STORAGE_KEY]: structuredClone(disk),
        })),
        set: jest.fn(async (next: Record<string, ThruputStorage>) => {
          if (failedWrite(next[THRUPUT_STORAGE_KEY]))
            throw new Error("Storage unavailable");
          disk = structuredClone(next[THRUPUT_STORAGE_KEY]);
        }),
        setAccessLevel: jest.fn(),
      },
      session: {
        setAccessLevel: jest.fn(),
        get: jest.fn(async () => structuredClone(sessionData)),
        set: jest.fn(async (value) => {
          Object.assign(sessionData, structuredClone(value));
        }),
      },
    },
    tabs: { sendMessage: jest.fn(async () => null), query: jest.fn() },
    windows: {
      create: jest.fn(async () => ({ id: 9, tabs: [{ id: 99 }] })),
      remove: jest.fn(async () => {}),
    },
    webNavigation: {
      getFrame: jest.fn(async () => ({
        documentId: "document-1",
        url: "https://app.example/",
      })),
    },
  }));
  signer = jest.fn(async (transaction, _address, bytes) => {
    const signed = await signTransaction(
      transaction,
      signingAccount.signers,
      networkHash(sha256Hash(bytes)),
    );
    return {
      signedTransaction: toHex0x(serializeSignedTransaction(signed)),
      hash: toBase58(hashSignedTransaction(signed)),
    };
  });
  operationSigner = jest.fn(async (preimage: Uint8Array) => ({
    signature: toHex0x((await new Ed25519Signer(seed).sign(preimage)).ed25519),
  }));
  jest.doMock("../vault", () => ({
    getThruputVault: jest.fn(async () => ({
      sessionKey: "session-1",
      accounts: [account],
      activePublicKey: account.stellarPublicKey,
    })),
    signThruputTransaction: signer,
    signThruputOperation: operationSigner,
  }));
  // The typing step has its own tests: here it returns a fixed review.
  describeOperation = jest.fn(async () => ({
    review: operationReview,
    preimage: operationPreimage,
  }));
  jest.doMock("../operations", () => ({
    ...jest.requireActual("../operations"),
    describeThruputOperation: describeOperation,
  }));
  send = jest.fn(async ({ signedTransaction }) => ({
    admission: "accepted",
    transactionHash: hashSignedTransaction(
      deserializeSignedTransaction(signedTransaction),
    ),
  }));
  jest.doMock("../network", () => ({
    connectThruput: jest.fn(async () => ({
      getChainTip: async () => ({ blockHeight: 1n }),
      sendTransaction: send,
    })),
    simulateThruput: jest.fn(),
    clearVerifiedThruputClients: jest.fn(),
    readThruputNetworkHash: jest.fn(
      async () => "NewFuturenetHash1111111111111111",
    ),
  }));
  jest.doMock("../portfolio", () => ({
    ...jest.requireActual("../portfolio"),
    prepareThruputTransfer: jest.fn(async () => unsignedTransaction()),
    loadThruputToken: jest.fn(async (_client, address: string) => ({
      address,
      symbol: "MINE",
      decimals: 6,
    })),
  }));
  browser = require("webextension-polyfill");
  handle = require("../service").handleThruputMessage;
});

const operationPreimage = new Uint8Array(80).fill(5);
const operationReview = {
  verifyingContract: toBase58(new Uint8Array(32).fill(6)),
  requestType: "Permit",
  request: "Permit({ amount: 1 })",
  expiryHeight: "100",
  blocksLeft: "99",
  nonce: "7",
};
const operationParams = (fields: Record<string, string> = {}) => ({
  account: account.address,
  networkHash: disk.networkHash,
  verifyingContract: operationReview.verifyingContract,
  blockExpiryHeight: "100",
  nonce: "7",
  body: "0x01",
  ...fields,
});

const connect = async (sender = pageSender) => {
  (browser.windows.create as jest.Mock).mockClear();
  const pending = request({ method: "connect" }, randomUUID(), sender);
  const id = await approvalId();
  expect(
    await call(ThruputUiAction.DECIDE, {
      id,
      accepted: true,
      accounts: [account.address],
    }),
  ).toEqual({ result: null });
  expect(await pending.response).toMatchObject({
    result: { accounts: [{ address: account.address }] },
  });
  (browser.windows.create as jest.Mock).mockClear();
};

const unsignedTransaction = () =>
  toHex0x(
    serializeTransaction(
      createTransaction({
        invocation: defaultWalletAdapter.createRootInvocation(
          signingAccount.address,
          {
            gasLimit: gasAmount(1000000n),
            invocation: ERC20.v0_1.transfer.invocation(
              signingAccount.address,
              gasAmount(500000n),
              { receiver: signingAccount.address, amount: 1n },
            ),
          },
        ),
        uniquifier: { nonce: 1n, block_expiry_height: blockHeight(100n) },
        auth_claim: signingAccount.authClaim,
        contracts_to_deploy: [],
      }),
    ),
  );

const sign = async () => {
  (browser.windows.create as jest.Mock).mockClear();
  const pending = request({
    method: "signTransaction",
    params: {
      account: account.address,
      networkHash: disk.networkHash,
      transaction: unsignedTransaction(),
    },
  });
  const id = await approvalId();
  const decision = await call(ThruputUiAction.DECIDE, {
    id,
    accepted: true,
    accounts: [],
  });
  expect(decision).toEqual({ result: null });
  return (
    (await pending.response) as {
      result: { signedTransaction: string; hash: string };
    }
  ).result;
};

describe("Thruput mode", () => {
  it("defaults to Stellar and persists the user's choice", async () => {
    expect(await call(ThruputUiAction.MODE)).toEqual({ result: false });
    expect(await call(ThruputUiAction.SET_MODE, { enabled: true })).toEqual({
      result: true,
    });
    expect(disk.thruputMode).toBe(true);
    expect(await call(ThruputUiAction.MODE)).toEqual({ result: true });
  });

  it("reads the mode while the wallet is locked", async () => {
    disk.thruputMode = true;
    const { getThruputVault } = require("../vault");
    (getThruputVault as jest.Mock).mockResolvedValue({
      sessionKey: "",
      accounts: [],
    });
    expect(await call(ThruputUiAction.MODE)).toEqual({ result: true });
  });

  it("rejects a mode that is not a boolean and from a page", async () => {
    expect(
      await call(ThruputUiAction.SET_MODE, { enabled: "yes" }),
    ).toMatchObject({ error: { code: -32602 } });
    expect(
      await call(ThruputUiAction.SET_MODE, { enabled: true }, pageSender),
    ).toMatchObject({ error: {} });
    expect(disk.thruputMode).toBeUndefined();
  });
});

describe("Thruput network reset", () => {
  it("pins the new Futurenet identity only on request and ends approvals", async () => {
    await connect();
    await sign();
    expect(disk.approvals).toHaveLength(1);
    const { readThruputNetworkHash } = require("../network");
    const networkHash = toBase58(new Uint8Array(32).fill(7));
    (readThruputNetworkHash as jest.Mock).mockResolvedValue(networkHash);
    expect(await call(ThruputUiAction.RESET_NETWORK)).toEqual({
      result: networkHash,
    });
    expect(disk.networkHash).toBe(networkHash);
    expect(disk.approvals).toEqual([]);
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
  });

  it("keeps the confirmed Futurenet identity when the user switches back", async () => {
    const { readThruputNetworkHash, connectThruput } = require("../network");
    const networkHash = toBase58(new Uint8Array(32).fill(7));
    (readThruputNetworkHash as jest.Mock).mockResolvedValue(networkHash);
    await call(ThruputUiAction.RESET_NETWORK);
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    const localHash = toBase58(new Uint8Array(32).fill(5));
    disk.customNetworks = [
      {
        id,
        name: "Local",
        rpcUrl: "http://127.0.0.1:19545",
        networkHash: localHash,
      },
    ];
    disk.network = id;
    disk.networkHash = localHash;
    expect(
      await call(ThruputUiAction.NETWORK, {
        network: ThruputNetwork.FUTURENET,
      }),
    ).toEqual({ result: null });
    expect(connectThruput).toHaveBeenLastCalledWith(
      expect.objectContaining({ networkHash }),
    );
    expect(disk.networkHash).toBe(networkHash);
  });

  it("keeps a Futurenet reset that was confirmed before futurenetHash existed", async () => {
    const confirmed = toBase58(new Uint8Array(32).fill(7));
    disk.networkHash = confirmed;
    delete disk.futurenetHash;
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    disk.customNetworks = [
      {
        id,
        name: "Local",
        rpcUrl: "http://127.0.0.1:19545",
        networkHash: toBase58(new Uint8Array(32).fill(5)),
      },
    ];
    expect(await call(ThruputUiAction.NETWORK, { network: id })).toEqual({
      result: null,
    });
    expect(disk.futurenetHash).toBe(confirmed);
    expect(
      await call(ThruputUiAction.NETWORK, {
        network: ThruputNetwork.FUTURENET,
      }),
    ).toEqual({ result: null });
    expect(disk.networkHash).toBe(confirmed);
  });

  it("does not reset Localnet", async () => {
    disk.network = ThruputNetwork.LOCALNET;
    disk.networkHash = THRUPUT_NETWORKS.localnet.networkHash;
    expect(await call(ThruputUiAction.RESET_NETWORK)).toMatchObject({
      error: { code: -32602 },
    });
  });
});

describe("Thruput custom networks", () => {
  // Not 9545: development builds have a built-in Localnet there.
  const rpcUrl = "http://127.0.0.1:19545";
  const localHash = toBase58(new Uint8Array(32).fill(5));
  const mockHash = (hash: string) => {
    const { readThruputNetworkHash } = require("../network");
    (readThruputNetworkHash as jest.Mock).mockResolvedValue(hash);
  };

  it("probes an RPC, then adds and selects the network that the user confirmed", async () => {
    mockHash(localHash);
    expect(
      await call(ThruputUiAction.PROBE_NETWORK, { rpcUrl: `${rpcUrl}/` }),
    ).toEqual({ result: { rpcUrl, networkHash: localHash } });
    const added = (await call(ThruputUiAction.ADD_NETWORK, {
      name: "Localnet",
      rpcUrl,
      networkHash: localHash,
      select: true,
    })) as { result: { id: string } };
    expect(added.result.id).toMatch(/^custom:/);
    expect(disk.customNetworks).toEqual([
      { id: added.result.id, name: "Localnet", rpcUrl, networkHash: localHash },
    ]);
    expect(disk.network).toBe(added.result.id);
    expect(disk.networkHash).toBe(localHash);
    expect(
      ((await call(ThruputUiAction.STATE)) as { result: ThruputState }).result
        .customNetworks,
    ).toHaveLength(1);
  });

  it("reports an RPC that stopped answering after the probe", async () => {
    const { readThruputNetworkHash } = require("../network");
    (readThruputNetworkHash as jest.Mock).mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );
    expect(
      await call(ThruputUiAction.ADD_NETWORK, {
        name: "Localnet",
        rpcUrl,
        networkHash: localHash,
        select: true,
      }),
    ).toEqual({ error: { code: 4900, message: "Could not reach this RPC" } });
    expect(disk.customNetworks).toBeUndefined();
  });

  it("does not add a network whose identity changed after the user saw it", async () => {
    mockHash(toBase58(new Uint8Array(32).fill(6)));
    expect(
      await call(ThruputUiAction.ADD_NETWORK, {
        name: "Localnet",
        rpcUrl,
        networkHash: localHash,
        select: true,
      }),
    ).toMatchObject({ error: { code: 4901 } });
    expect(disk.customNetworks).toBeUndefined();
  });

  it.each([
    "http://example.com",
    "ftp://127.0.0.1",
    "https://user:pw@rpc.example",
  ])("rejects the RPC URL %s", async (url) => {
    expect(
      await call(ThruputUiAction.PROBE_NETWORK, { rpcUrl: url }),
    ).toMatchObject({ error: { code: -32602, message: "Invalid RPC URL" } });
  });

  it("resets a custom network to the identity that the user confirms", async () => {
    const id = `custom:${randomUUID()}`;
    disk.customNetworks = [
      {
        id: id as `custom:${string}`,
        name: "Local",
        rpcUrl,
        networkHash: localHash,
      },
    ];
    disk.network = id as `custom:${string}`;
    disk.networkHash = localHash;
    const resetHash = toBase58(new Uint8Array(32).fill(9));
    mockHash(resetHash);
    expect(await call(ThruputUiAction.RESET_NETWORK)).toEqual({
      result: resetHash,
    });
    expect(disk.networkHash).toBe(resetHash);
    expect(disk.customNetworks?.[0].networkHash).toBe(resetHash);
  });

  it("selects a reset network with its old identity so the user can confirm the reset", async () => {
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    disk.customNetworks = [
      { id, name: "Local", rpcUrl, networkHash: localHash },
    ];
    const { connectThruput } = require("../network");
    const { WalletProviderError } = require("@thruputchain/client/provider");
    connectThruput.mockRejectedValueOnce(
      new WalletProviderError(4901, "Thruput network identity changed"),
    );
    expect(await call(ThruputUiAction.NETWORK, { network: id })).toEqual({
      result: null,
    });
    expect(disk.network).toBe(id);
    expect(disk.networkHash).toBe(localHash);
    const resetHash = toBase58(new Uint8Array(32).fill(9));
    mockHash(resetHash);
    expect(await call(ThruputUiAction.RESET_NETWORK)).toEqual({
      result: resetHash,
    });
    expect(disk.customNetworks?.[0].networkHash).toBe(resetHash);
  });

  it("does not select Localnet when its identity changed", async () => {
    const before = structuredClone(disk);
    const { connectThruput } = require("../network");
    const { WalletProviderError } = require("@thruputchain/client/provider");
    connectThruput.mockRejectedValueOnce(
      new WalletProviderError(4901, "Thruput network identity changed"),
    );
    expect(
      await call(ThruputUiAction.NETWORK, { network: ThruputNetwork.LOCALNET }),
    ).toMatchObject({ error: { code: 4901 } });
    expect(disk).toEqual(before);
  });

  it("keeps a network while it has an unresolved transfer", async () => {
    await connect();
    const signed = await sign();
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    disk.customNetworks = [
      { id, name: "Local", rpcUrl, networkHash: localHash },
    ];
    disk.outgoing = [
      {
        network: id,
        networkHash: localHash,
        hash: signed.hash,
        signedTransaction: signed.signedTransaction,
        account: account.address,
        createdAt: 1,
        outcome: ThruputOutcome.SUBMITTED,
      },
    ];
    expect(
      await call(ThruputUiAction.REMOVE_NETWORK, { network: id }),
    ).toMatchObject({ error: { code: -32002 } });
    expect(disk.customNetworks).toHaveLength(1);
    disk.outgoing[0].outcome = ThruputOutcome.CONFIRMED;
    expect(await call(ThruputUiAction.REMOVE_NETWORK, { network: id })).toEqual(
      { result: null },
    );
    expect(disk.customNetworks).toEqual([]);
  });

  it("keeps the selected network, which is in use", async () => {
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    disk.customNetworks = [
      { id, name: "Local", rpcUrl, networkHash: localHash },
    ];
    disk.network = id;
    disk.networkHash = localHash;
    expect(
      await call(ThruputUiAction.REMOVE_NETWORK, { network: id }),
    ).toMatchObject({ error: { code: -32002, message: "Network is in use" } });
    expect(disk.customNetworks).toHaveLength(1);
    expect(disk.network).toBe(id);
  });

  it("adds a network without selecting it when the user does not ask to", async () => {
    mockHash(localHash);
    const before = { network: disk.network, networkHash: disk.networkHash };
    await connect();
    const approvals = structuredClone(disk.approvals);
    const added = (await call(ThruputUiAction.ADD_NETWORK, {
      name: "Localnet",
      rpcUrl,
      networkHash: localHash,
      select: false,
    })) as { result: { id: string } };
    expect(disk.customNetworks).toEqual([
      { id: added.result.id, name: "Localnet", rpcUrl, networkHash: localHash },
    ]);
    expect(disk).toMatchObject(before);
    expect(disk.approvals).toEqual(approvals);
  });

  it("requires the add request to say whether to select the network", async () => {
    mockHash(localHash);
    expect(
      await call(ThruputUiAction.ADD_NETWORK, {
        name: "Localnet",
        rpcUrl,
        networkHash: localHash,
      }),
    ).toMatchObject({ error: { code: -32602 } });
    expect(disk.customNetworks).toBeUndefined();
  });

  it("refuses an RPC that is already added", async () => {
    mockHash(localHash);
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    disk.customNetworks = [
      { id, name: "Local", rpcUrl, networkHash: localHash },
    ];
    expect(
      await call(ThruputUiAction.ADD_NETWORK, {
        name: "Again",
        rpcUrl,
        networkHash: localHash,
        select: false,
      }),
    ).toMatchObject({ error: { message: "Network already added" } });
  });

  describe("editing", () => {
    const id = `custom:${randomUUID()}` as `custom:${string}`;
    const movedUrl = "http://127.0.0.1:19546";
    const network = () => ({
      id,
      name: "Local",
      rpcUrl,
      networkHash: localHash,
    });

    it("renames a network without reading its RPC", async () => {
      disk.customNetworks = [network()];
      const { readThruputNetworkHash } = require("../network");
      (readThruputNetworkHash as jest.Mock).mockClear();
      expect(
        await call(ThruputUiAction.EDIT_NETWORK, {
          network: id,
          name: "  Dev node ",
          rpcUrl,
        }),
      ).toEqual({ result: null });
      expect(disk.customNetworks).toEqual([{ ...network(), name: "Dev node" }]);
      expect(readThruputNetworkHash).not.toHaveBeenCalled();
    });

    it("moves a network to an RPC that reports its identity", async () => {
      disk.customNetworks = [network()];
      mockHash(localHash);
      expect(
        await call(ThruputUiAction.EDIT_NETWORK, {
          network: id,
          name: "Local",
          rpcUrl: `${movedUrl}/`,
        }),
      ).toEqual({ result: null });
      expect(disk.customNetworks).toEqual([{ ...network(), rpcUrl: movedUrl }]);
    });

    it("refuses an RPC of another network, and keeps the network", async () => {
      disk.customNetworks = [network()];
      mockHash(toBase58(new Uint8Array(32).fill(6)));
      expect(
        await call(ThruputUiAction.EDIT_NETWORK, {
          network: id,
          name: "Local",
          rpcUrl: movedUrl,
        }),
      ).toMatchObject({
        error: { code: 4901, message: "This RPC is a different network" },
      });
      expect(disk.customNetworks).toEqual([network()]);
    });

    it("ends work on the selected network when it moves to another RPC", async () => {
      disk.customNetworks = [network()];
      disk.network = id;
      disk.networkHash = localHash;
      await connect();
      await sign();
      expect(disk.approvals).toHaveLength(1);
      mockHash(localHash);
      expect(
        await call(ThruputUiAction.EDIT_NETWORK, {
          network: id,
          name: "Local",
          rpcUrl: movedUrl,
        }),
      ).toEqual({ result: null });
      expect(disk.approvals).toEqual([]);
      expect(disk.network).toBe(id);
      expect(disk.networkHash).toBe(localHash);
    });

    it("refuses an RPC that another network uses, and unknown networks", async () => {
      const other = `custom:${randomUUID()}` as `custom:${string}`;
      disk.customNetworks = [
        network(),
        { id: other, name: "Other", rpcUrl: movedUrl, networkHash: localHash },
      ];
      expect(
        await call(ThruputUiAction.EDIT_NETWORK, {
          network: id,
          name: "Local",
          rpcUrl: movedUrl,
        }),
      ).toMatchObject({ error: { message: "Network already added" } });
      expect(
        await call(ThruputUiAction.EDIT_NETWORK, {
          network: ThruputNetwork.FUTURENET,
          name: "Mine",
          rpcUrl,
        }),
      ).toMatchObject({ error: { message: "Unsupported network" } });
    });
  });
});

describe("Thruput provider boundaries", () => {
  it("pins network selection and revokes approvals and connections on a switch", async () => {
    await connect();
    await sign();
    expect(disk.approvals).toHaveLength(1);
    const { connectThruput } = require("../network");
    expect(
      await call(ThruputUiAction.NETWORK, { network: "localnet" }),
    ).toEqual({ result: null });
    expect(connectThruput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        network: ThruputNetwork.LOCALNET,
        networkHash: THRUPUT_NETWORKS.localnet.networkHash,
      }),
    );
    expect(disk.approvals).toEqual([]);
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
    expect(
      await call(ThruputUiAction.NETWORK, { network: "futurenet" }),
    ).toEqual({ result: null });
    expect(connectThruput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        network: ThruputNetwork.FUTURENET,
        networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
      }),
    );
  });

  it("keeps the current selection and permissions when network validation fails", async () => {
    await connect();
    const before = structuredClone(disk);
    const { connectThruput } = require("../network");
    connectThruput.mockRejectedValueOnce(
      new Error("Thruput network identity changed"),
    );
    expect(
      await call(ThruputUiAction.NETWORK, { network: "localnet" }),
    ).toMatchObject({ error: { message: "Thruput network identity changed" } });
    expect(disk).toEqual(before);
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [{ address: account.address }] },
    });
  });

  it("retires persisted Devnet permissions during migration", async () => {
    const marker = toHex0x(
      new Uint8Array(
        await webcrypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(
            JSON.stringify([
              "session-1",
              account.stellarPublicKey,
              [account],
              "devnet",
              disk.networkHash,
              undefined,
            ]),
          ),
        ),
      ),
    );
    sessionData.thruputPermissions = {
      marker,
      grants: [[pageSender.origin, [account.address]]],
    };
    (disk as unknown as { network: string }).network = "devnet";
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
    expect(disk.network).toBe(ThruputNetwork.FUTURENET);
  });
  it("retains signed evidence when admission is unfamiliar", async () => {
    await connect();
    const signed = await sign();
    send.mockImplementationOnce(async ({ signedTransaction }) => ({
      transactionHash: hashSignedTransaction(
        deserializeSignedTransaction(signedTransaction),
      ),
      admission: { raw: "futureAdmission" },
    }));
    const response = await request({
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    }).response;
    expect(response).toMatchObject({ error: { code: 4900 } });
    expect(disk.outgoing[0]).toMatchObject({
      hash: signed.hash,
      signedTransaction: signed.signedTransaction,
      outcome: "unknown",
    });
    expect(disk.outgoing[0].admission).toContain("futureAdmission");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps commitment and unknown execution during observation", async () => {
    await connect();
    const signed = await sign();
    await request({
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    }).response;
    const { connectThruput } = jest.requireMock("../network");
    connectThruput.mockResolvedValue({
      getTransactionReceipt: async () => ({
        transactionHash: hashSignedTransaction(
          deserializeSignedTransaction(
            Buffer.from(signed.signedTransaction.slice(2), "hex"),
          ),
        ),
        blockHeight: 9n,
        execution: { raw: { result: "future" } },
      }),
    });
    await call(ThruputUiAction.OBSERVE, {
      hash: signed.hash,
      networkHash: disk.networkHash,
    });
    expect(disk.outgoing[0]).toMatchObject({
      outcome: "unknown",
      blockHeight: "9",
      signedTransaction: signed.signedTransaction,
    });
    expect(disk.outgoing[0].execution).toContain("future");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("honors cancellation while the initial session read is still pending", async () => {
    const vault = jest.requireMock<typeof import("../vault")>("../vault");
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    (vault.getThruputVault as jest.Mock).mockImplementationOnce(async () => {
      await gate;
      return {
        sessionKey: "session-1",
        accounts: [account],
        activePublicKey: account.stellarPublicKey,
      };
    });
    const pending = request({ method: "connect" });
    await waitFor(() => expect(vault.getThruputVault).toHaveBeenCalled());
    await handle(
      { type: EXTERNAL_SERVICE_TYPES.THRUPUT_CANCEL, id: pending.id },
      pageSender,
    );
    resume();
    expect(await pending.response).toMatchObject({ error: { code: 4001 } });
    expect(browser.windows.create).not.toHaveBeenCalled();
  });
  it("refuses a transaction with more grants than it shows, before opening an approval", async () => {
    await connect();
    const grant = (children: AuthTokenNode[] = []): AuthTokenNode => ({
      consumer_address: signingAccount.address,
      payload: authTokenPayload(new Uint8Array([1])),
      child_nodes: children as AuthTokenNode["child_nodes"],
    });
    const grantWithChildren = (count: number) =>
      serialize(
        grant(Array.from({ length: count }, () => grant())),
        codec.AuthTokenNode,
      );
    const transfer = ERC20.v0_1.transfer.invocation(
      signingAccount.address,
      gasAmount(500000n),
      { receiver: signingAccount.address, amount: 1n },
    );
    const transaction = toHex0x(
      serializeTransaction(
        createTransaction({
          invocation: DefaultWallet.v0_1.execute.invocation(
            signingAccount.address,
            gasAmount(1000000n),
            {
              // 11 grants that each pass on 2: 33 grants in all.
              mints: Array.from({ length: 11 }, () => grantWithChildren(2)),
              calls: [
                {
                  target: transfer.invoked_address,
                  entrypoint: transfer.entrypoint,
                  gas_limit: transfer.gas_limit,
                  calldata: transfer.calldata,
                  tokens: [],
                },
              ],
            },
          ),
          uniquifier: { nonce: 1n, block_expiry_height: blockHeight(100n) },
          auth_claim: signingAccount.authClaim,
          contracts_to_deploy: [],
        }),
      ),
    );
    const response = await request({
      method: "signTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        transaction,
      },
    }).response;
    expect(response).toMatchObject({
      error: { code: -32602, message: expect.stringContaining("at most 32") },
    });
    expect(browser.windows.create).not.toHaveBeenCalled();
  });

  it("rejects a wrong signing network before opening an approval", async () => {
    await connect();
    const response = await request({
      method: "signTransaction",
      params: {
        account: account.address,
        networkHash: toBase58(new Uint8Array(32).fill(1)),
        transaction: unsignedTransaction(),
      },
    }).response;
    expect(response).toMatchObject({ error: { code: 4901 } });
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(signer).not.toHaveBeenCalled();
  });

  it("does not return a signature when locking races signing", async () => {
    await connect();
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const implementation = signer.getMockImplementation()!;
    signer.mockImplementationOnce(async (...args) => {
      await gate;
      return implementation(...args);
    });
    const pending = request({
      method: "signTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        transaction: unsignedTransaction(),
      },
    });
    const id = await approvalId();
    const decision = call(ThruputUiAction.DECIDE, {
      id,
      accepted: true,
      accounts: [],
    });
    await waitFor(() => expect(signer).toHaveBeenCalled());
    const vault = jest.requireMock<typeof import("../vault")>("../vault");
    (vault.getThruputVault as jest.Mock).mockResolvedValue({
      sessionKey: "",
      accounts: [],
      activePublicKey: account.stellarPublicKey,
    });
    await call(ThruputUiAction.STATE);
    resume();
    expect(await decision).toMatchObject({ error: { code: 4100 } });
    expect(await pending.response).toMatchObject({ error: { code: 4001 } });
    expect(disk.approvals).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });
  it("retires durable approvals and grants on persisted account selection", async () => {
    await connect();
    await sign();
    expect(disk.approvals).toHaveLength(1);
    const { tabs } = jest.requireMock("webextension-polyfill");
    tabs.sendMessage.mockClear();
    await call(ThruputUiAction.SELECT_ACCOUNT, { account: account.address });
    // The connected page learns at once that its connection ended.
    expect(tabs.sendMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        change: expect.objectContaining({ accounts: [] }),
      }),
      expect.anything(),
    );
    await call(ThruputUiAction.STATE);
    expect(disk.selectedAccounts?.[disk.networkHash]).toBe(account.address);
    expect(disk.approvals).toHaveLength(0);
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps a connection request through unlock without granting access early", async () => {
    const vault = jest.requireMock<typeof import("../vault")>("../vault");
    (vault.getThruputVault as jest.Mock).mockResolvedValue({
      sessionKey: "",
      accounts: [],
      activePublicKey: account.stellarPublicKey,
    });
    const pending = request({ method: "connect" });
    const id = await approvalId();
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
    (vault.getThruputVault as jest.Mock).mockResolvedValue({
      sessionKey: "",
      accounts: [],
      activePublicKey: "public-metadata-hydrating",
    });
    await call(ThruputUiAction.STATE);
    (vault.getThruputVault as jest.Mock).mockResolvedValue({
      sessionKey: "new-session",
      accounts: [account],
      activePublicKey: account.stellarPublicKey,
    });
    await call(ThruputUiAction.STATE);
    expect(
      await call(ThruputUiAction.DECIDE, {
        id,
        accepted: true,
        accounts: [account.address],
      }),
    ).toEqual({ result: null });
    expect(await pending.response).toMatchObject({
      result: { accounts: [{ address: account.address }] },
    });
  });

  it("discards an unused signature approval across worker restart while keeping its account grant", async () => {
    await connect();
    const signed = await sign();
    expect(disk.approvals).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
    jest.resetModules();
    handle = require("../service").handleThruputMessage;
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [{ address: account.address }] },
    });
    expect(disk.approvals).toEqual([]);
    expect(
      await request({
        method: "submitTransaction",
        params: {
          account: account.address,
          networkHash: disk.networkHash,
          signedTransaction: signed.signedTransaction,
        },
      }).response,
    ).toMatchObject({ error: { code: 4100 } });
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps grants and outgoing evidence across restart without allowing signature reuse", async () => {
    await connect();
    const signed = await sign();
    const submit = {
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    };
    await request(submit).response;
    jest.resetModules();
    handle = require("../service").handleThruputMessage;
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [{ address: account.address }] },
    });
    expect(disk.outgoing[0].hash).toBe(signed.hash);
    expect(await request(submit).response).toMatchObject({
      error: { code: 4100 },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not restore grants into a different unlocked vault session", async () => {
    await connect();
    jest.resetModules();
    handle = require("../service").handleThruputMessage;
    jest.requireMock("../vault").getThruputVault.mockResolvedValue({
      sessionKey: "session-2",
      accounts: [account],
      activePublicKey: account.stellarPublicKey,
    });
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
  });

  it("isolates four origins through connection, disconnect, and worker restart", async () => {
    const senders = [5173, 5174, 5175, 5176].map(
      (port) =>
        ({
          ...pageSender,
          origin: `http://127.0.0.1:${port}`,
          url: `http://127.0.0.1:${port}/`,
          documentId: `document-${port}`,
          tab: { id: port },
        }) as ThruputSender,
    );
    (browser.webNavigation.getFrame as jest.Mock).mockImplementation(
      async ({ tabId }) => ({
        documentId: `document-${tabId}`,
        url: `http://127.0.0.1:${tabId}/`,
      }),
    );
    for (const sender of senders) await connect(sender);
    await request({ method: "disconnect" }, randomUUID(), senders[0]).response;
    jest.resetModules();
    handle = require("../service").handleThruputMessage;
    for (const [index, sender] of senders.entries()) {
      expect(
        await request({ method: "getSession" }, randomUUID(), sender).response,
      ).toMatchObject({
        result: { accounts: index === 0 ? [] : [{ address: account.address }] },
      });
    }
  });

  it("ignores wallet actions that name an Object property", async () => {
    for (const action of ["constructor", "toString", "__proto__"])
      expect(await call(action as ThruputUiAction, {}, uiSender)).toMatchObject(
        { error: { code: 4200 } },
      );
  });

  it("restricts storage access before it uses Thruput storage", async () => {
    const session = browser.storage.session as unknown as {
      setAccessLevel: jest.Mock;
    };
    const restrict = session.setAccessLevel;
    restrict.mockRejectedValueOnce(new Error("Unavailable"));
    expect(await call(ThruputUiAction.STATE)).toMatchObject({
      error: { code: -32603 },
    });
    expect(browser.storage.local.set).not.toHaveBeenCalled();
  });

  it("rejects page access to trusted UI and rejects subframes", async () => {
    expect(await call(ThruputUiAction.STATE, {}, pageSender)).toMatchObject({
      error: { code: 4100 },
    });
    expect(
      await handle(
        {
          type: EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER,
          id: randomUUID(),
          request: { method: "getSession" },
        },
        { ...pageSender, frameId: 1 },
      ),
    ).toMatchObject({ error: { code: 4100 } });
    expect(send).not.toHaveBeenCalled();
  });

  it("requires the exact approval window and cancels only the requesting document", async () => {
    const pending = request({ method: "connect" });
    const id = await approvalId();
    expect(
      await call(
        ThruputUiAction.DECIDE,
        { id, accepted: true, accounts: [account.address] },
        { ...uiSender, tab: { id: 100 } } as ThruputSender,
      ),
    ).toMatchObject({ error: { code: 4100 } });
    await handle(
      { type: EXTERNAL_SERVICE_TYPES.THRUPUT_CANCEL, id: pending.id },
      pageSender,
    );
    expect(await pending.response).toMatchObject({ error: { code: 4001 } });
    expect(await request({ method: "getSession" }).response).toMatchObject({
      result: { accounts: [] },
    });
  });

  it("consumes an approval once under concurrent submissions and persists recovery first", async () => {
    await connect();
    const signed = await sign();
    send.mockImplementation(async (tx) => {
      expect(disk.approvals).toHaveLength(0);
      expect(disk.outgoing).toHaveLength(1);
      expect(disk.outgoing[0].hash).toBe(signed.hash);
      expect(disk.outgoing[0].signedTransaction).toBe(signed.signedTransaction);
      return {
        admission: "accepted",
        transactionHash: hashSignedTransaction(
          deserializeSignedTransaction(tx.signedTransaction),
        ),
      };
    });
    const submit = {
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    };
    const responses = await Promise.all([
      request(submit).response,
      request(submit).response,
    ]);
    expect(responses.filter((response) => "result" in response)).toHaveLength(
      1,
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(disk.outgoing[0].outcome).toBe("submitted");
  });

  it("does not broadcast when approval consumption cannot be saved", async () => {
    await connect();
    const signed = await sign();
    failedWrite = (next) => next.outgoing.length > 0;
    const response = await request({
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    }).response;
    expect(response).toMatchObject({ error: { code: -32603 } });
    expect(send).not.toHaveBeenCalled();
    expect(disk.approvals).toHaveLength(1);
    expect(disk.outgoing).toHaveLength(0);
  });

  it("retains uncertainty after a lost submit response and never broadcasts twice", async () => {
    await connect();
    const signed = await sign();
    send.mockRejectedValueOnce(new Error("Connection lost"));
    const submit = {
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    };
    expect(await request(submit).response).toMatchObject({
      error: { code: 4900 },
    });
    expect(disk.outgoing[0].outcome).toBe("unknown");
    expect(await request(submit).response).toMatchObject({
      error: { code: 4100 },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not broadcast when the site is revoked during submission", async () => {
    await connect();
    const signed = await sign();
    // Revoke the site while submit checks the page after it saves the record.
    const getFrame = browser.webNavigation.getFrame as jest.Mock;
    const frame = getFrame.getMockImplementation()!;
    getFrame.mockImplementation(async (details) => {
      if (disk.outgoing.length > 0)
        await call(ThruputUiAction.REVOKE, { origin: pageSender.origin });
      return frame(details);
    });
    const response = await request({
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: disk.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    }).response;
    expect(response).toMatchObject({ error: { code: 4100 } });
    expect(send).not.toHaveBeenCalled();
  });

  it("disconnect retires signatures but preserves transaction recovery", async () => {
    await connect();
    const signed = await sign();
    await request({ method: "disconnect" }).response;
    expect(
      await request({
        method: "submitTransaction",
        params: {
          account: account.address,
          networkHash: disk.networkHash,
          signedTransaction: signed.signedTransaction,
        },
      }).response,
    ).toMatchObject({ error: { code: 4100 } });
    expect(disk.approvals).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Thruput wallet sends", () => {
  const prepare = async () => {
    const response = (await call(ThruputUiAction.PREPARE_TRANSFER, {
      account: account.address,
      token: HOG_TOKEN.address,
      recipient: account.address,
      amount: "1",
    })) as { result: { id: string; networkHash: string } };
    expect(response.result).toMatchObject({ networkHash: disk.networkHash });
    return response.result.id;
  };
  const sendPrepared = (id: unknown) =>
    call(ThruputUiAction.SEND, { account: account.address, id });

  it("signs and submits a prepared transfer once without opening a window", async () => {
    const id = await prepare();
    expect(signer).not.toHaveBeenCalled();
    expect(await sendPrepared(id)).toHaveProperty("result");
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(signer).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(disk.outgoing).toHaveLength(1);
    expect(disk.approvals).toHaveLength(0);
    expect(await sendPrepared(id)).toMatchObject({ error: { code: 4100 } });
    expect(signer).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("forgets prepared transfers when the session changes", async () => {
    const id = await prepare();
    await call(ThruputUiAction.SELECT_ACCOUNT, { account: account.address });
    await call(ThruputUiAction.STATE);
    expect(await sendPrepared(id)).toMatchObject({ error: { code: 4100 } });
    expect(signer).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects a prepared transfer after its review expires", async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now);
    try {
      const id = await prepare();
      clock.mockReturnValue(now + 120_000);
      expect(await sendPrepared(id)).toMatchObject({ error: { code: 4100 } });
    } finally {
      clock.mockRestore();
    }
    expect(signer).not.toHaveBeenCalled();
  });

  it("does not sign transaction bytes that the wallet did not prepare", async () => {
    expect(
      await call(ThruputUiAction.SEND, {
        account: account.address,
        networkHash: disk.networkHash,
        transaction: unsignedTransaction(),
      }),
    ).toMatchObject({ error: {} });
    expect(await sendPrepared(randomUUID())).toMatchObject({
      error: { code: 4100 },
    });
    expect(signer).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not send from a web page", async () => {
    const id = await prepare();
    expect(
      await call(
        ThruputUiAction.SEND,
        { account: account.address, id },
        pageSender,
      ),
    ).toMatchObject({ error: {} });
    expect(signer).not.toHaveBeenCalled();
  });
});

describe("Thruput token lookup", () => {
  const token = toBase58(new Uint8Array(32).fill(0x66));
  const lookup = (address: string, sender = uiSender) =>
    call(
      ThruputUiAction.LOOKUP_TOKEN,
      { account: account.address, token: address },
      sender,
    );

  it("reads a token without saving it", async () => {
    expect(await lookup(token)).toEqual({
      result: { address: token, symbol: "MINE", decimals: 6, tracked: false },
    });
    expect(disk.tokens[disk.networkHash] ?? []).toHaveLength(0);
  });

  it("marks tracked tokens", async () => {
    expect(await lookup(HOG_TOKEN.address)).toEqual({
      result: { ...HOG_TOKEN, tracked: true },
    });
    await call(ThruputUiAction.ADD_TOKEN, {
      account: account.address,
      token,
    });
    expect(await lookup(token)).toMatchObject({ result: { tracked: true } });
  });

  it("rejects an invalid address and web pages", async () => {
    expect(await lookup("not an address")).toMatchObject({ error: {} });
    expect(await lookup(token, pageSender)).toMatchObject({ error: {} });
    expect(disk.tokens[disk.networkHash] ?? []).toHaveLength(0);
  });
});

describe("Thruput signOperation", () => {
  it("shows the typed operation and returns a signature that verifies", async () => {
    await connect();
    const pending = request({
      method: "signOperation",
      params: operationParams(),
    });
    const id = await approvalId();
    expect(await call(ThruputUiAction.APPROVAL, { id })).toMatchObject({
      result: { account: account.address, operation: operationReview },
    });
    expect(
      await call(ThruputUiAction.DECIDE, { id, accepted: true, accounts: [] }),
    ).toEqual({ result: null });
    const { result } = (await pending.response) as {
      result: { signature: string };
    };
    expect(result.signature).toMatch(/^0x[0-9a-f]{128}$/);
    expect(operationSigner).toHaveBeenCalledWith(
      operationPreimage,
      account.address,
      "session-1",
    );
    // The wallet keeps nothing to submit.
    expect(disk.approvals).toHaveLength(0);
  });

  it("refuses a request that it cannot type, before opening a window", async () => {
    await connect();
    const { WalletProviderError } = jest.requireActual<
      typeof import("@thruputchain/client/provider")
    >("@thruputchain/client/provider");
    describeOperation.mockRejectedValueOnce(
      new WalletProviderError(-32602, "The verifying contract has no spec"),
    );
    expect(
      await request({ method: "signOperation", params: operationParams() })
        .response,
    ).toMatchObject({ error: { code: -32602 } });
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(operationSigner).not.toHaveBeenCalled();
  });

  it("refuses another network or an account that the site cannot use", async () => {
    await connect();
    expect(
      await request({
        method: "signOperation",
        params: operationParams({
          networkHash: toBase58(new Uint8Array(32).fill(1)),
        }),
      }).response,
    ).toMatchObject({ error: { code: 4901 } });
    expect(
      await request({
        method: "signOperation",
        params: operationParams({
          account: toBase58(new Uint8Array(32).fill(2)),
        }),
      }).response,
    ).toMatchObject({ error: { code: 4100 } });
    expect(describeOperation).not.toHaveBeenCalled();
    expect(browser.windows.create).not.toHaveBeenCalled();
  });

  it("ends an operation that expired while the user reviewed it", async () => {
    await connect();
    // The test chain is at block 1.
    const pending = request({
      method: "signOperation",
      params: operationParams({ blockExpiryHeight: "1" }),
    });
    const id = await approvalId();
    expect(
      await call(ThruputUiAction.DECIDE, { id, accepted: true, accounts: [] }),
    ).toMatchObject({ error: { code: -32602 } });
    expect(operationSigner).not.toHaveBeenCalled();
    expect(await pending.response).toMatchObject({
      error: { code: -32602, message: "The operation has expired" },
    });
    expect(browser.windows.remove).toHaveBeenCalled();
  });

  it("opens no window when the session changes or the page cancels while the wallet types the operation", async () => {
    await connect();
    // Cancel first: the session change ends the site's connection.
    for (const end of ["cancel", "lock"]) {
      let resume!: () => void;
      const typed = new Promise<void>((resolve) => {
        resume = resolve;
      });
      describeOperation.mockImplementationOnce(async () => {
        await typed;
        return { review: operationReview, preimage: operationPreimage };
      });
      const pending = request({
        method: "signOperation",
        params: operationParams(),
      });
      await waitFor(() => expect(describeOperation).toHaveBeenCalled());
      describeOperation.mockClear();
      if (end === "cancel") {
        await handle(
          { type: EXTERNAL_SERVICE_TYPES.THRUPUT_CANCEL, id: pending.id },
          pageSender,
        );
      } else {
        const vault = jest.requireMock<typeof import("../vault")>("../vault");
        (vault.getThruputVault as jest.Mock).mockResolvedValueOnce({
          sessionKey: "session-2",
          accounts: [account],
          activePublicKey: account.stellarPublicKey,
        });
        await call(ThruputUiAction.STATE);
      }
      resume();
      expect(await pending.response).toMatchObject({ error: { code: 4001 } });
      expect(browser.windows.create).not.toHaveBeenCalled();
    }
    expect(operationSigner).not.toHaveBeenCalled();
  });

  it("returns no signature when the user rejects", async () => {
    await connect();
    const rejected = request({
      method: "signOperation",
      params: operationParams(),
    });
    const id = await approvalId();
    await call(ThruputUiAction.DECIDE, { id, accepted: false, accounts: [] });
    expect(await rejected.response).toMatchObject({ error: { code: 4001 } });
    expect(operationSigner).not.toHaveBeenCalled();
  });

  it("returns no signature when locking races signing", async () => {
    await connect();
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const implementation = operationSigner.getMockImplementation()!;
    operationSigner.mockImplementationOnce(async (...args) => {
      await gate;
      return implementation(...args);
    });
    const pending = request({
      method: "signOperation",
      params: operationParams(),
    });
    const id = await approvalId();
    const decision = call(ThruputUiAction.DECIDE, {
      id,
      accepted: true,
      accounts: [],
    });
    await waitFor(() => expect(operationSigner).toHaveBeenCalled());
    const vault = jest.requireMock<typeof import("../vault")>("../vault");
    (vault.getThruputVault as jest.Mock).mockResolvedValue({
      sessionKey: "",
      accounts: [],
      activePublicKey: account.stellarPublicKey,
    });
    await call(ThruputUiAction.STATE);
    resume();
    expect(await decision).toMatchObject({ error: { code: 4100 } });
    expect(await pending.response).toMatchObject({ error: { code: 4001 } });
  });
});
