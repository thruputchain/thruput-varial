import {
  createThruputClient,
  HttpTransport,
  toBase58,
  type Transaction,
  type CoreThruputClient,
} from "@thruputchain/client";
import { WalletProviderError } from "@thruputchain/client/provider";
import semver from "semver";
import {
  THRUPUT_NETWORKS,
  type ThruputNetworkSelection,
} from "thruput/networks";

export const requireThruputCompatibility = async (
  client: Pick<CoreThruputClient, "getVersion">,
) => {
  const version = await client.getVersion();
  if (
    !semver.valid(version.wireFormat) ||
    !semver.satisfies(version.wireFormat, ">=13.0.0 <14.0.0")
  ) {
    throw new WalletProviderError(
      4200,
      "This wallet requires RPC wire 13.x. Use a local node with Thruput CLI 0.32.2 or later. Devnet is not yet supported.",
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
  const identity = await client.getNetworkInfo();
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
  // The claim names the key by hash; the view carries no key or signature.
  return client.view({
    contract: transaction.invocation.invoked_address,
    entrypoint: transaction.invocation.entrypoint,
    calldata: transaction.invocation.calldata,
    gasLimit: transaction.invocation.gas_limit,
    authClaim: transaction.auth_claim,
  });
};
