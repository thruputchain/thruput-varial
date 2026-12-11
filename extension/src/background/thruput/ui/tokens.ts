import {
  parseWalletIdentifier,
  WalletProviderError,
} from "@thruputchain/client/provider";

import { store } from "../context";
import { fundThruputAccount } from "../funding";
import { loadThruputPortfolio, loadThruputToken } from "../portfolio";
import { assertCurrent, currentEpoch } from "../session";
import type { AccountRequest } from "./types";

const MAX_USER_TOKENS = 64;

export const portfolio = async ({
  value,
  account,
  client,
  tokens,
}: AccountRequest) => {
  const { data } = value;
  const userTokens = new Set(
    (data.tokens[data.networkHash] || []).map((token) => token.address),
  );
  const balances = await loadThruputPortfolio(client, account.address, tokens);
  return balances.map((balance) => ({
    ...balance,
    manual: userTokens.has(balance.address),
  }));
};

/** Reads a token's metadata from its contract. Saves nothing. */
export const lookupToken = async ({
  message,
  value,
  client,
  tokens,
}: AccountRequest) => {
  const address = parseWalletIdentifier(message.token);
  // A tracked token shows the metadata the wallet uses for it. The native
  // token has no metadata calls.
  const tracked = tokens.find((item) => item.address === address);
  if (tracked) return { ...tracked, tracked: true };
  const token = await loadThruputToken(client, address);
  await assertCurrent(value.epoch);
  return { ...token, tracked: false };
};

export const addToken = async ({ message, value, client }: AccountRequest) => {
  const { networkHash } = value.data;
  const token = await loadThruputToken(
    client,
    parseWalletIdentifier(message.token),
  );
  await assertCurrent(value.epoch);
  await store.update((next) => {
    if (currentEpoch() !== value.epoch)
      throw new WalletProviderError(4100, "Wallet session changed");
    const list = next.tokens[networkHash] || [];
    if (list.length >= MAX_USER_TOKENS)
      throw new WalletProviderError(-32602, "Token limit reached");
    next.tokens[networkHash] = [
      ...list.filter((existing) => existing.address !== token.address),
      token,
    ];
  });
  return token;
};

export const removeToken = async ({ message, value }: AccountRequest) => {
  const { networkHash } = value.data;
  const address = parseWalletIdentifier(message.token);
  await store.update((next) => {
    next.tokens[networkHash] = (next.tokens[networkHash] || []).filter(
      (token) => token.address !== address,
    );
  });
  return null;
};

export const airdrop = ({ value, account, client }: AccountRequest) =>
  fundThruputAccount(store, client, value.data.networkHash, account.address);
