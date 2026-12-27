import {
  addressFromBase58,
  defaultWalletAdapter,
  prepareTransaction,
  pubkeyAccountPreimage,
  parseUnits,
  serializeTransaction,
  toHex0x,
  fixedFromBase58,
} from "@thruputchain/client";
import {
  ERC20,
  ERC20Metadata,
  Token,
  TokenMetadata,
} from "@thruputchain/client/contracts";
import {
  AuthClaimType,
  CryptographicScheme,
  ed25519PublicKey,
  gasAmount,
} from "@thruputchain/protocol";
import type { WalletAccount } from "@thruputchain/client/provider";
import { HOG_ADDRESS, type ThruputToken } from "thruput/networks";
import type { ThruputBalance } from "thruput/types";
import type { connectThruput } from "./network";

type Client = Awaited<ReturnType<typeof connectThruput>>;

export const publicThruputAccount = (account: WalletAccount) => ({
  address: addressFromBase58(account.address),
  authClaim: {
    claim_type: AuthClaimType.kPubkeySignature,
    pubkey_preimage: pubkeyAccountPreimage(
      {
        scheme: CryptographicScheme.Ed25519,
        ed25519: ed25519PublicKey(fixedFromBase58(account.publicKey, 32)),
      },
      BigInt(account.nonce),
    ),
  } as const,
});

const tokenBalance = async (client: Client, token: string, owner: string) => {
  const request = {
    client,
    address: addressFromBase58(token),
    args: { addr: addressFromBase58(owner) },
  };
  const balance = ERC20.v0_1.getBalanceOf;
  try {
    return (await balance.view(request)).value;
  } catch (error) {
    if (balance.decodeError(error)?.kind !== "fault") throw error;
    return (await Token.v0_1.getBalanceOf.view(request)).value;
  }
};

export const loadThruputPortfolio = async (
  client: Client,
  owner: string,
  tokens: ThruputToken[],
): Promise<ThruputBalance[]> => {
  const balances: ThruputBalance[] = [];
  for (let offset = 0; offset < tokens.length; offset += 4) {
    balances.push(
      ...(await Promise.all(
        tokens.slice(offset, offset + 4).map(async (token) => {
          try {
            const balance =
              token.address === HOG_ADDRESS
                ? (
                    await client.getBalance({
                      address: addressFromBase58(owner),
                    })
                  ).rawBalance
                : await tokenBalance(client, token.address, owner);
            return { ...token, balance: balance.toString() };
          } catch {
            return { ...token, error: "Balance unavailable" };
          }
        }),
      )),
    );
  }
  return balances;
};

export const loadThruputToken = async (
  client: Client,
  address: string,
): Promise<ThruputToken> => {
  const contract = addressFromBase58(address);
  const read = (metadata: typeof ERC20Metadata | typeof TokenMetadata) =>
    Promise.all([
      metadata.v0_1.symbol.view({ client, address: contract }),
      metadata.v0_1.decimals.view({ client, address: contract }),
    ]);
  const [symbol, decimals] = await read(ERC20Metadata).catch((error) => {
    const { symbol, decimals } = ERC20Metadata.v0_1;
    const failure = symbol.decodeError(error) ?? decimals.decodeError(error);
    if (failure?.kind !== "fault") throw error;
    return read(TokenMetadata);
  });
  if (!symbol.value?.trim()) throw new Error("Missing token symbol");
  if (decimals.value === null || decimals.value < 0n || decimals.value > 38n) {
    throw new Error("Unsupported token precision");
  }
  return {
    address,
    symbol: symbol.value.trim().slice(0, 32),
    decimals: Number(decimals.value),
  };
};

export const prepareThruputTransfer = async (
  client: Client,
  account: WalletAccount,
  token: ThruputToken,
  recipient: string,
  inputAmount: string,
) => {
  const amount = parseUnits(inputAmount, token.decimals);
  if (amount <= 0n || amount >= 2n ** 128n)
    throw new Error("Amount is out of range");
  const publicAccount = publicThruputAccount(account);
  const invocation = defaultWalletAdapter.createRootInvocation(
    publicAccount.address,
    {
      gasLimit: gasAmount(1_000_000n),
      invocation: ERC20.v0_1.transfer.invocation(
        addressFromBase58(token.address),
        gasAmount(500_000n),
        {
          receiver: addressFromBase58(recipient),
          amount,
        },
      ),
    },
  );
  const transaction = await prepareTransaction(client, publicAccount, {
    invocation,
  });
  return toHex0x(serializeTransaction(transaction));
};
