import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { ROUTES } from "popup/constants/routes";

const SELECTED_CHAIN_KEY = "selectedChain";

export enum WalletChain {
  STELLAR = "stellar",
  THRUPUT = "thruput",
}

export const useSelectedChain = () => {
  const { pathname, search } = useLocation();
  const requested = new URLSearchParams(search).get("chain");
  const explicit =
    pathname === ROUTES.thruput
      ? WalletChain.THRUPUT
      : requested === WalletChain.STELLAR || requested === WalletChain.THRUPUT
        ? requested
        : null;
  const chain =
    explicit ??
    (sessionStorage.getItem(SELECTED_CHAIN_KEY) === WalletChain.STELLAR
      ? WalletChain.STELLAR
      : WalletChain.THRUPUT);

  useEffect(() => {
    if (explicit) sessionStorage.setItem(SELECTED_CHAIN_KEY, explicit);
  }, [explicit]);

  return chain;
};
