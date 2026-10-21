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
  THRUPUT_NETWORKS,
  type ThruputNetworkSelection,
} from "thruput/networks";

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
      "This wallet requires RPC wire 14.x. Use Thruput CLI 0.33.0. Devnet is not yet supported.",
    );
  }
};

/** Never learn a new signing identity implicitly from an RPC response. */
export const connectThruput = async (selection: ThruputNetworkSelection) => {
  const client = await createThruputClient({
    transport: new HttpTransport(THRUPUT_NETWORKS[selection.network].rpcUrl, {
      timeoutMs: 15000,
    }),
  });
  await requireThruputCompatibility(client);
  const identity = await client.getNetworkInfo({});
  if (toBase58(identity.networkHash) !== selection.networkHash) {
    throw new WalletProviderError(4901, "Thruput network identity changed");
  }
  return client;
};

/** Callers must first check the transaction's pubkey claim against `account`. */
export const simulateThruput = async (
  selection: ThruputNetworkSelection,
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
