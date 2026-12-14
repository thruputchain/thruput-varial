import type { TFunction } from "i18next";
import {
  addressFromBase58,
  addressToStrkey,
  formatUnits,
  parseAddress,
  toBase58,
} from "@thruputchain/client";

import { ThruputRequestError } from "popup/helpers/thruput";
import type { ThruputState } from "thruput/types";
import {
  HOG_TOKEN,
  ThruputNetwork,
  thruputNetworkInfo,
  type ThruputCustomNetwork,
  type ThruputNetworkId,
  type ThruputToken,
} from "thruput/networks";

/** The checksummed Z address that users see. The wire format stays base58. */
export const displayAddress = (address: string) =>
  addressToStrkey(addressFromBase58(address));

export const shortAddress = (address: string) => {
  const value = displayAddress(address);
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
};

/** The host of a connected app's origin, for example "app.example.com". */
export const siteHost = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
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

/** The name of a token on screen. The native token is never shown by symbol. */
export const tokenLabel = (t: TFunction, token: ThruputToken) =>
  token.address === HOG_TOKEN.address ? t("Native tokens") : token.symbol;

/**
 * An amount with its unit, such as "20 EURC". A native amount has no unit,
 * as on Home, unless `withNativeLabel` asks for "1000 Native tokens".
 */
export const tokenAmount = (
  t: TFunction,
  token: ThruputToken,
  rawAmount: string,
  withNativeLabel = false,
) => {
  const amount = formatBalance(rawAmount, token.decimals);
  if (token.address !== HOG_TOKEN.address) return `${amount} ${token.symbol}`;
  return withNativeLabel ? `${amount} ${t("Native tokens")}` : amount;
};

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

export const networkLabel = (
  t: TFunction,
  network: ThruputNetworkId,
  customNetworks: readonly ThruputCustomNetwork[] = [],
) => {
  if (network === ThruputNetwork.FUTURENET) return t("Thruput Futurenet");
  if (network === ThruputNetwork.LOCALNET) return t("Thruput Localnet");
  return (
    thruputNetworkInfo(network, customNetworks)?.name ?? t("Removed network")
  );
};

export const chainNetworkLabel = (t: TFunction, wallet: ThruputState) => {
  const { network, customNetworks } = wallet;
  const name =
    network === ThruputNetwork.FUTURENET
      ? t("Futurenet")
      : network === ThruputNetwork.LOCALNET
        ? t("Localnet")
        : networkLabel(t, network, customNetworks);
  return `${t("Thruput")} · ${name}`;
};

export const explorerLink = (
  network: ThruputNetworkId,
  kind: "tx" | "address",
  value: string,
) => {
  const base = thruputNetworkInfo(network)?.explorerUrl;
  return base ? `${base}/${kind}/${value}` : null;
};

/** The message from requireThruputCompatibility for an older RPC. */
export const INCOMPATIBLE_RPC_MESSAGE =
  "This wallet requires RPC wire 14.x. Connect to a compatible Thruput network.";

/** The provider code that marks a pinned network that no longer matches. */
export const NETWORK_CHANGED_CODE = 4901;

/** A ThruputRequestError, or its code and message from Redux state. */
const isThruputError = (
  error: unknown,
): error is Pick<ThruputRequestError, "code" | "message"> =>
  error instanceof ThruputRequestError ||
  (!!error &&
    typeof error === "object" &&
    !(error instanceof Error) &&
    typeof (error as { code?: unknown }).code === "number" &&
    typeof (error as { message?: unknown }).message === "string");

/**
 * Turns a background error into translated text. The text comes from fixed
 * translation keys, never from the error message itself.
 */
export const errorText = (t: TFunction, error: unknown): string => {
  if (!isThruputError(error)) return t("Wallet request failed");
  switch (error.message) {
    case "Add the token first":
      return t("Add the token first");
    case "Token limit reached":
      return t("Token limit reached");
    case "Amount is out of range":
      return t("Amount is out of range");
    case "Observe the unresolved transfer before sending again":
      return t("Observe the unresolved transfer before sending again");
    case "Review the transfer again":
      return t("Review the transfer again");
    case "Check the unresolved transfers on this network first":
      return t(
        "Check the unresolved transfers on this network in Activity before you remove it.",
      );
    case "Invalid RPC URL":
      return t(
        "Use https, or http for a node on this computer (localhost or 127.0.0.1).",
      );
    case "Could not reach this RPC":
      return t("Could not reach this RPC. Check that the node is running.");
    case "Network already added":
      return t("This network is already added.");
    case "This RPC is a different network":
      return t("This RPC is a different network. Add it as a new network.");
    case "Network is in use":
      return t("Please select a different network before removing it.");
    case "Network limit reached":
      return t("Remove a network before you add another.");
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

/**
 * Enter and Space activate a row that has Varial's markup with
 * role="button", as they do for a native button.
 */
export const activateOnKey =
  (activate: () => void) =>
  (event: { key: string; preventDefault(): void }) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    activate();
  };
