import { useEffect, useState } from "react";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";
import type { SwapQuote } from "thruput/swap/types";

const DEBOUNCE_MS = 250;
const REFRESH_MS = 10_000;
const RETRY_MS = 5_000;

interface QuoteState {
  key: string;
  quote?: SwapQuote;
  pending: boolean;
  error: string;
}

export const useSwapQuote = ({
  account,
  tokenIn,
  tokenOut,
  amount,
  slippageBps,
  poolKey,
  enabled,
}: {
  account: string;
  tokenIn: string;
  tokenOut: string;
  amount: string;
  slippageBps: number;
  poolKey: string;
  enabled: boolean;
}) => {
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify([
    account,
    tokenIn,
    tokenOut,
    amount,
    slippageBps,
    poolKey,
    revision,
  ]);
  const [state, setState] = useState<QuoteState>({
    key: "",
    pending: false,
    error: "",
  });
  useEffect(() => {
    if (!enabled) {
      setState({ key: "", pending: false, error: "" });
      return;
    }
    let active = true;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const update = async () => {
      setState((previous) => ({
        key,
        quote: previous.key === key ? previous.quote : undefined,
        pending: true,
        error: "",
      }));
      try {
        const quote = await thruputRequest<SwapQuote>(
          ThruputUiAction.SWAP_QUOTE,
          { account, tokenIn, tokenOut, amount, slippageBps },
        );
        if (!active) return;
        if (quote.expiresAt <= Date.now())
          throw new Error("Swap quote expired. Wait for an updated quote.");
        clearTimeout(expiry);
        setState({ key, quote, pending: false, error: "" });
        expiry = setTimeout(() => {
          if (active) setState({ key, pending: true, error: "" });
        }, quote.expiresAt - Date.now());
        timer = setTimeout(update, REFRESH_MS);
      } catch (cause) {
        if (!active) return;
        clearTimeout(expiry);
        setState({
          key,
          pending: false,
          error:
            cause instanceof Error
              ? cause.message
              : "Swap data could not be loaded",
        });
        timer = setTimeout(update, RETRY_MS);
      }
    };
    timer = setTimeout(update, DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [account, tokenIn, tokenOut, amount, slippageBps, poolKey, key, enabled]);
  const matches = enabled && state.key === key;
  return {
    quote: matches ? state.quote : undefined,
    pending: enabled && (!matches || state.pending),
    error: matches ? state.error : "",
    refresh: () => setRevision((previous) => previous + 1),
  };
};
