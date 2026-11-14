import type { TFunction } from "i18next";
import {
  addressFromBase58,
  addressToStrkey,
  formatUnits,
  parseAddress,
  toBase58,
} from "@thruputchain/client";

import { ThruputRequestError } from "popup/helpers/thruput";
import {
  HOG_TOKEN,
  THRUPUT_NETWORKS,
  ThruputNetwork,
  type ThruputToken,
} from "thruput/networks";

/** The checksummed Z address that users see. The wire format stays base58. */
export const displayAddress = (address: string) =>
  addressToStrkey(addressFromBase58(address));

export const shortAddress = (address: string) => {
  const value = displayAddress(address);
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
};

/** Accepts a Z address or base58. Returns base58, or null if not valid. */
export const parseUserAddress = (input: string): string | null => {
  try {
    return toBase58(parseAddress(input.trim()));
  } catch {
    return null;
  }
};

export const formatBalance = (raw: string | undefined, decimals: number) =>
  raw === undefined ? "—" : formatUnits(BigInt(raw), decimals);

export const tokenLabel = (t: TFunction, token: ThruputToken) =>
  token.address === HOG_TOKEN.address ? t("Thruput tokens") : token.symbol;

/**
 * The letter in a token badge. Example test tokens add a "t" to the symbol
 * (tUSDC), so the badge uses the letter after it.
 */
export const tokenBadge = (token: ThruputToken) =>
  token.address === HOG_TOKEN.address
    ? "T"
    : token.symbol
        .replace(/^t(?=[A-Z])/, "")
        .charAt(0)
        .toUpperCase();

export const networkLabel = (t: TFunction, network: ThruputNetwork) =>
  network === ThruputNetwork.LOCALNET
    ? t("Thruput Localnet")
    : t("Thruput Futurenet");

export const explorerLink = (
  network: ThruputNetwork,
  kind: "tx" | "address",
  value: string,
) => {
  const base = THRUPUT_NETWORKS[network].explorerUrl;
  return base ? `${base}/${kind}/${value}` : null;
};

/** The message from requireThruputCompatibility for an older RPC. */
export const INCOMPATIBLE_RPC_MESSAGE =
  "This wallet requires RPC wire 14.x. Connect to a compatible Thruput network.";

/** The provider code that marks a pinned network that no longer matches. */
export const NETWORK_CHANGED_CODE = 4901;

/**
 * Turns a background error into translated text. The text comes from fixed
 * translation keys, never from the error message itself.
 */
export const errorText = (t: TFunction, error: unknown): string => {
  if (!(error instanceof ThruputRequestError))
    return t("Wallet request failed");
  switch (error.message) {
    case "Add the token first":
      return t("Add the token first");
    case "Token limit reached":
      return t("Token limit reached");
    case "Amount is out of range":
      return t("Amount is out of range");
    case "Observe the unresolved transfer before sending again":
      return t("Observe the unresolved transfer before sending again");
    case "Unsupported token precision":
      return t("This contract is not a supported token.");
    case INCOMPATIBLE_RPC_MESSAGE:
      return t(
        "This Thruput endpoint needs an update before it can be used with this wallet.",
      );
    default:
      break;
  }
  switch (error.code) {
    case 4001:
      return t("The request was canceled.");
    case 4100:
      return t("Unlock the wallet and try again.");
    case NETWORK_CHANGED_CODE:
      return t("The Thruput network changed. Check the network and try again.");
    case -32002:
      return t("Another request is in progress. Try again when it finishes.");
    case -32602:
      return t("Check the details and try again.");
    default:
      return t("Wallet request failed");
  }
};
