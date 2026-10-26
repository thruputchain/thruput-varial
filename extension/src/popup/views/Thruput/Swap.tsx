import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { formatUnits, parseUnits } from "@thruputchain/client";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";
import { blocksSwap } from "thruput/swap/record";
import { swapDeploymentKey } from "thruput/swap/deployment";
import type { SwapInfo, SwapQuote } from "thruput/swap/types";
import type { ThruputToken } from "thruput/networks";
import { useSwapQuote } from "./useSwapQuote";
import { SwapDetails } from "./SwapDetails";
import { SwapRecords } from "./SwapRecords";
import "./swap.scss";

export const Swap = ({
  account,
  onChanged,
}: {
  account: string;
  onChanged: () => Promise<void>;
}) => {
  const { t } = useTranslation();
  const [info, setInfo] = useState<SwapInfo>();
  const [selectedIn, setSelectedIn] = useState("");
  const [selectedOut, setSelectedOut] = useState("");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  const [submittedQuote, setSubmittedQuote] = useState<SwapQuote>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const live = useRef(false);
  const refresh = useCallback(async () => {
    const next = await thruputRequest<SwapInfo>(ThruputUiAction.SWAP_INFO, {
      account,
    });
    if (live.current) {
      setInfo(next);
      setRefreshError("");
    }
  }, [account]);
  useEffect(() => {
    live.current = true;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        await refresh();
      } catch {
        if (!stopped) setRefreshError("Swap data could not be loaded");
      } finally {
        if (!stopped) timer = setTimeout(poll, 3000);
      }
    };
    void poll();
    return () => {
      stopped = true;
      live.current = false;
      clearTimeout(timer);
    };
  }, [refresh]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      if (live.current)
        setError(
          cause instanceof Error ? cause.message : "Swap request failed",
        );
    } finally {
      if (live.current) {
        setBusy(false);
        setSubmittedQuote(undefined);
        quoted.refresh();
        void refresh().catch(() => {});
      }
    }
  };
  const tokens = useMemo(
    () => [
      ...new Map(
        (info?.pools || [])
          .flatMap((pool) => pool.deployment.tokens)
          .map((token) => [token.address, token]),
      ).values(),
    ],
    [info?.pools],
  );
  const initial = info?.pools[0];
  const tokenIn = selectedIn || initial?.deployment.tokens[0].address || "";
  const tokenOut = selectedOut || initial?.deployment.tokens[1].address || "";
  const input = tokens.find((token) => token.address === tokenIn);
  const output = tokens.find((token) => token.address === tokenOut);
  const pool = info?.pools.find(
    ({ deployment }) =>
      tokenIn !== tokenOut &&
      deployment.tokens.some((token) => token.address === tokenIn) &&
      deployment.tokens.some((token) => token.address === tokenOut),
  );
  const pending =
    !!pool &&
    !!info?.records.some((record) => blocksSwap(record, pool.deployment));
  let validAmount = false;
  try {
    validAmount = !!input && parseUnits(amount.trim(), input.decimals) > 0n;
  } catch {
    /* Incomplete decimal input has no quote. */
  }
  const quoted = useSwapQuote({
    account,
    tokenIn,
    tokenOut,
    amount: amount.trim(),
    slippageBps,
    poolKey: pool ? swapDeploymentKey(pool.deployment) : "",
    enabled: !!pool?.balances && validAmount && !pending && !busy,
  });
  const quote = busy ? submittedQuote : quoted.quote;
  const canSwap =
    !busy &&
    !pending &&
    !quoted.pending &&
    !!quoted.quote &&
    quoted.quote.expiresAt > Date.now();
  const label = (token: ThruputToken) =>
    tokens.some(
      (other) =>
        other.address !== token.address && other.symbol === token.symbol,
    )
      ? `${token.symbol} (${token.address.slice(0, 6)}…${token.address.slice(-4)})`
      : token.symbol;
  const balancePool = info?.pools.find(
    (item) =>
      item.balances &&
      item.deployment.tokens.some((token) => token.address === tokenIn),
  );
  const balance =
    balancePool?.balances && input
      ? balancePool.balances[
          balancePool.deployment.tokens[0].address === input.address ? 0 : 1
        ]
      : undefined;
  const edit = (change: () => void) => {
    setError("");
    change();
  };
  return (
    <section className="ThruputSwap" aria-busy={busy}>
      {error || quoted.error || refreshError || info?.discoveryError ? (
        <p role="alert" className="Thruput__notice">
          {t(
            error || quoted.error || refreshError || info?.discoveryError || "",
          )}
        </p>
      ) : null}
      {!info ? (
        <p role="status">{t("Loading swap…")}</p>
      ) : !tokens.length ? (
        <p className="Thruput__notice">
          {t(
            "This swap deployment is unavailable. Existing records are kept for recovery.",
          )}
        </p>
      ) : null}
      {tokens.length > 0 ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSwap || !quoted.quote) return;
            if (quoted.quote.expiresAt <= Date.now()) {
              quoted.refresh();
              return;
            }
            const accepted = quoted.quote;
            setSubmittedQuote(accepted);
            void run(async () => {
              await thruputRequest(ThruputUiAction.SWAP_CONFIRM, {
                account,
                id: accepted.id,
                accepted: true,
              });
              await onChanged();
            });
          }}
        >
          <div className="ThruputSwap__amount-card">
            <label htmlFor="thruput-swap-amount">{t("You pay")}</label>
            <div className="ThruputSwap__amount-row">
              <input
                className="ThruputSwap__amount-input"
                id="thruput-swap-amount"
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                required
                value={amount}
                disabled={busy || pending}
                placeholder="0"
                onChange={(event) => edit(() => setAmount(event.target.value))}
              />
              <select
                name="inputToken"
                aria-label={t("Pay asset")}
                value={tokenIn}
                disabled={busy || pending}
                onChange={(event) =>
                  edit(() => {
                    const next = event.target.value;
                    setSelectedIn(next);
                    if (next === tokenOut) setSelectedOut(tokenIn);
                  })
                }
              >
                {tokens.map((token) => (
                  <option key={token.address} value={token.address}>
                    {label(token)}
                  </option>
                ))}
              </select>
            </div>
            <div className="Thruput__muted">
              {t("Available: {{amount}}", {
                amount:
                  balance !== undefined && input
                    ? formatUnits(BigInt(balance), input.decimals)
                    : "—",
              })}
            </div>
          </div>
          <button
            type="button"
            className="ThruputSwap__direction"
            aria-label={t("Switch swap direction")}
            disabled={busy || pending}
            onClick={() =>
              edit(() => {
                setSelectedIn(tokenOut);
                setSelectedOut(tokenIn);
              })
            }
          >
            <Icon.RefreshCw02 />
          </button>
          <div className="ThruputSwap__amount-card">
            <label htmlFor="thruput-swap-output">{t("You receive")}</label>
            <div className="ThruputSwap__amount-row">
              <input
                className="ThruputSwap__amount-input"
                id="thruput-swap-output"
                name="outputAmount"
                readOnly
                aria-busy={quoted.pending}
                value={
                  quote && output
                    ? formatUnits(BigInt(quote.amountOut), output.decimals)
                    : ""
                }
                placeholder="—"
              />
              <select
                name="outputToken"
                aria-label={t("Receive asset")}
                value={tokenOut}
                disabled={busy || pending}
                onChange={(event) =>
                  edit(() => {
                    const next = event.target.value;
                    setSelectedOut(next);
                    if (next === tokenIn) setSelectedIn(tokenOut);
                  })
                }
              >
                {tokens.map((token) => (
                  <option key={token.address} value={token.address}>
                    {label(token)}
                  </option>
                ))}
              </select>
            </div>
            <div className="ThruputSwap__quote-status" role="status">
              {quoted.pending
                ? t("Updating quote…")
                : !pool
                  ? t("No direct pool is available for this pair")
                  : !pool.balances
                    ? t("Swap deployment is unavailable or incompatible")
                    : ""}
            </div>
          </div>
          <Button type="submit" variant="primary" size="md" disabled={!canSwap}>
            {busy ? t("Working…") : t("Swap")}
          </Button>
          <div className="ThruputSwap__settings">
            <label htmlFor="thruput-swap-slippage">
              {t("Slippage tolerance")}
            </label>
            <select
              id="thruput-swap-slippage"
              name="slippage"
              value={slippageBps}
              disabled={busy || pending}
              onChange={(event) =>
                edit(() => setSlippageBps(Number(event.target.value)))
              }
            >
              <option value={10}>0.1%</option>
              <option value={50}>0.5%</option>
              <option value={100}>1%</option>
            </select>
          </div>
          <SwapDetails quote={quote} />
        </form>
      ) : null}
      {info ? (
        <SwapRecords
          info={info}
          account={account}
          busy={busy}
          run={run}
          refresh={refresh}
          onChanged={onChanged}
        />
      ) : null}
    </section>
  );
};
