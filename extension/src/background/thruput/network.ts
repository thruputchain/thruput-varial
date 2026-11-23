import {
  createThruputClient,
  HttpTransport,
  toBase58,
  type Transaction,
  type CoreThruputClient,
  NativeRpcError,
  NativeRpcErrorCode,
} from "@thruputchain/client";
import { WalletProviderError } from "@thruputchain/client/provider";
import semver from "semver";
import { AuthClaimType } from "@thruputchain/protocol";
import {
  thruputNetworkInfo,
  type ThruputCustomNetwork,
  type ThruputNetworkSelection,
} from "thruput/networks";

/** A selection, with the custom networks that it can refer to. */
export type ThruputEndpoint = ThruputNetworkSelection & {
  customNetworks?: readonly ThruputCustomNetwork[];
};

const rpcUrlFor = (endpoint: ThruputEndpoint) => {
  const info = thruputNetworkInfo(endpoint.network, endpoint.customNetworks);
  if (!info) throw new WalletProviderError(-32602, "Unsupported network");
  return info.rpcUrl;
};

/** Retry only a snapshot that has not reached the requested commitment height. */
export const waitForThruputRead = async <T>(
  read: () => Promise<T>,
): Promise<T> => {
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      return await read();
    } catch (error) {
      if (
        !(error instanceof NativeRpcError) ||
        error.code !== NativeRpcErrorCode.StateHeightUnavailable ||
        Date.now() >= deadline
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
};

export const requireThruputCompatibility = async (
  client: Pick<CoreThruputClient, "getVersionInfo">,
) => {
  const version = await client.getVersionInfo({});
  if (
    !semver.valid(version.wireFormat) ||
    !semver.satisfies(version.wireFormat, ">=14.0.0 <15.0.0")
  ) {
    throw new WalletProviderError(
      4200,
      "This wallet requires RPC wire 14.x. Connect to a compatible Thruput network.",
    );
  }
};

const createCompatibleClient = async (rpcUrl: string) => {
  const client = await createThruputClient({
    transport: new HttpTransport(rpcUrl, {
      timeoutMs: 15000,
    }),
  });
  await requireThruputCompatibility(client);
  return client;
};

/**
 * Reads the network hash that an RPC reports now. Pin it only after the user
 * confirms it: for a new network, or after a reset.
 */
export const readThruputNetworkHash = async (rpcUrl: string) => {
  const client = await createCompatibleClient(rpcUrl);
  return toBase58((await client.getNetworkInfo({})).networkHash);
};

/** Never learn a new signing identity implicitly from an RPC response. */
const connectVerified = async (
  selection: ThruputNetworkSelection,
  rpcUrl: string,
) => {
  const client = await createCompatibleClient(rpcUrl);
  const identity = await client.getNetworkInfo({});
  if (toBase58(identity.networkHash) !== selection.networkHash) {
    throw new WalletProviderError(4901, "Thruput network identity changed");
  }
  return client;
};

type VerifiedClient = Awaited<ReturnType<typeof connectVerified>>;

// The wallet checks the RPC version and network identity again after this
// time, so it finds a network reset quickly.
const VERIFIED_CLIENT_TTL_MS = 30_000;
const verifiedClients = new Map<
  string,
  { client: Promise<VerifiedClient>; expiresAt: number }
>();

/** Forgets verified clients, for example after a network change. */
export const clearVerifiedThruputClients = () => verifiedClients.clear();

/**
 * Returns a client for the selected network, after the RPC proves the pinned
 * network identity. Reuses a verified client for a short time.
 */
export const connectThruput = async (
  endpoint: ThruputEndpoint,
): Promise<VerifiedClient> => {
  const rpcUrl = rpcUrlFor(endpoint);
  const key = JSON.stringify([endpoint.network, endpoint.networkHash, rpcUrl]);
  const cached = verifiedClients.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.client;
  const client = connectVerified(endpoint, rpcUrl);
  verifiedClients.set(key, {
    client,
    expiresAt: Date.now() + VERIFIED_CLIENT_TTL_MS,
  });
  client.catch(() => {
    if (verifiedClients.get(key)?.client === client)
      verifiedClients.delete(key);
  });
  return client;
};

/** Callers must first check the transaction's pubkey claim against `account`. */
export const simulateThruput = async (
  selection: ThruputEndpoint,
  transaction: Transaction,
) => {
  const client = await connectThruput(selection);
  if (transaction.auth_claim.claim_type !== AuthClaimType.kPubkeySignature)
    throw new WalletProviderError(4200, "Unsupported authorization assumption");
  // The claim names the key by hash; the view carries no key or signature.
  return client.simulateInvocation({
    address: transaction.invocation.invoked_address,
    entrypoint: transaction.invocation.entrypoint,
    calldata: transaction.invocation.calldata,
    gasLimit: transaction.invocation.gas_limit,
    assumedAuth: {
      kind: "pubkeySignature",
      pubkeyHash: transaction.auth_claim.pubkey_preimage.pubkey_hash,
      accountNonce: transaction.auth_claim.pubkey_preimage.nonce,
    },
  });
};
