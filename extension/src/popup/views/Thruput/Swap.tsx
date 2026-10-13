import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { formatUnits } from "@groundhogchain/client";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";
import { isSwapTerminal, blocksSwap } from "thruput/swap/record";
import { swapDeploymentKey } from "thruput/swap/deployment";
import {
  SwapPhase,
  SWAP_EXECUTION_BUDGET,
  QUEUE_EXECUTION_BUDGET,
  type SwapInfo,
  type SwapQuote,
  type SwapProgress,
} from "thruput/swap/types";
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
  const [inputIndex, setInputIndex] = useState<0 | 1>(0);
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  const [quote, setQuote] = useState<SwapQuote>();
  const [resumeId, setResumeId] = useState<string>();
  const [retryId, setRetryId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const live = useRef(false);
  const refresh = useCallback(async () => {
    const next = await thruputRequest<SwapInfo>(ThruputUiAction.SWAP_INFO, {
      account,
    });
    if (live.current) setInfo(next);
  }, [account]);
  useEffect(() => {
    live.current = true;
    void refresh().catch(() => {
      if (live.current) setError("Swap data could not be loaded");
    });
    const timer = setInterval(() => {
      void refresh().catch(() => {});
    }, 3000);
    return () => {
      live.current = false;
      clearInterval(timer);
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
        void refresh().catch(() => {});
      }
    }
  };
  const pending =
    info?.deployment &&
    info.records.some((record) => blocksSwap(record, info.deployment!));
  const currentDeployment = (record: SwapProgress) =>
    !!info?.deployment &&
    swapDeploymentKey(record.quote.deployment) ===
      swapDeploymentKey(info.deployment);
  const tokens = info?.deployment?.tokens;
  const statuses = {
    [SwapPhase.REVIEWED]: t("Preparing swap"),
    [SwapPhase.ENQUEUE_UNKNOWN]: t("Checking swap submission"),
    [SwapPhase.QUEUED]: t("Queued for execution"),
    [SwapPhase.PROCESSING_UNKNOWN]: t("Checking queue processing"),
    [SwapPhase.COMPLETED]: t("Swap completed"),
    [SwapPhase.FAILED]: t("Swap failed"),
  };
  return (
    <section className="ThruputSwap" aria-busy={busy}>
      {error ? (
        <p role="alert" className="Thruput__notice">
          {t(error)}
        </p>
      ) : null}
      {!info ? (
        <p role="status">{t("Loading swap…")}</p>
      ) : !tokens ? (
        <p className="Thruput__notice">
          {t(
            "This swap deployment is unavailable. Existing records are kept for recovery.",
          )}
        </p>
      ) : null}
      {tokens && !quote && !pending ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const next = await thruputRequest<SwapQuote>(
                ThruputUiAction.SWAP_QUOTE,
                { account, inputIndex, amount, slippageBps },
              );
              if (live.current) setQuote(next);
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
                disabled={busy}
                placeholder="0"
                onChange={(event) => setAmount(event.target.value)}
              />
              <select
                name="inputToken"
                aria-label={t("Pay asset")}
                value={inputIndex}
                disabled={busy}
                onChange={(event) =>
                  setInputIndex(Number(event.target.value) as 0 | 1)
                }
              >
                {tokens.map((token, index) => (
                  <option key={token.address} value={index}>
                    {token.symbol}
                  </option>
                ))}
              </select>
            </div>
            <div className="Thruput__muted">
              {t("Available: {{amount}}", {
                amount: formatUnits(
                  BigInt(info.balances?.[inputIndex] || "0"),
                  tokens[inputIndex].decimals,
                ),
              })}
            </div>
          </div>
          <button
            type="button"
            className="ThruputSwap__direction"
            aria-label={t("Switch swap direction")}
            disabled={busy}
            onClick={() => setInputIndex(inputIndex === 0 ? 1 : 0)}
          >
            <Icon.RefreshCw02 />
          </button>
          <div className="ThruputSwap__amount-card">
            <div>{t("You receive")}</div>
            <div className="ThruputSwap__receive">
              {tokens[1 - inputIndex].symbol}
            </div>
            <div className="Thruput__muted">
              {t("Review the live quote before confirming.")}
            </div>
          </div>
          <label htmlFor="thruput-swap-slippage">
            {t("Slippage tolerance")}
          </label>
          <select
            id="thruput-swap-slippage"
            name="slippage"
            value={slippageBps}
            disabled={busy}
            onChange={(event) => setSlippageBps(Number(event.target.value))}
          >
            <option value={10}>0.1%</option>
            <option value={50}>0.5%</option>
            <option value={100}>1%</option>
          </select>
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={busy || !amount}
          >
            {t("Review swap")}
          </Button>
        </form>
      ) : null}
      {quote ? (
        <section aria-label={t("Review swap")}>
          <h2>{t("Review swap")}</h2>
          <dl>
            <dt>{t("Network")}</dt>
            <dd>{t("Thruput Localnet")}</dd>
            <dt>{t("You pay")}</dt>
            <dd>
              {formatUnits(
                BigInt(quote.amountIn),
                quote.deployment.tokens[quote.inputIndex].decimals,
              )}{" "}
              {quote.deployment.tokens[quote.inputIndex].symbol}
            </dd>
            <dt>{t("Expected output")}</dt>
            <dd>
              {formatUnits(
                BigInt(quote.amountOut),
                quote.deployment.tokens[1 - quote.inputIndex].decimals,
              )}{" "}
              {quote.deployment.tokens[1 - quote.inputIndex].symbol}
            </dd>
            <dt>{t("Minimum received")}</dt>
            <dd>
              {formatUnits(
                BigInt(quote.minimumOut),
                quote.deployment.tokens[1 - quote.inputIndex].decimals,
              )}{" "}
              {quote.deployment.tokens[1 - quote.inputIndex].symbol}
            </dd>
            <dt>{t("Price impact")}</dt>
            <dd>{formatUnits(BigInt(quote.priceImpactBps), 2)}%</dd>
            <dt>{t("Pool fee")}</dt>
            <dd>0.3%</dd>
            <dt>{t("Allowance increase")}</dt>
            <dd>
              {formatUnits(
                BigInt(quote.allowanceIncrease),
                quote.deployment.tokens[quote.inputIndex].decimals,
              )}{" "}
              {quote.deployment.tokens[quote.inputIndex].symbol}
            </dd>
          </dl>
          <p>
            {t(
              "This confirms the swap request and one separate queue-processing transaction. Tokens arrive only after the swap executes.",
            )}
          </p>
          <p className="Thruput__muted">
            {t(
              "Quotes expire after 30 seconds. Available Thruput tokens are required for scheduling and storage.",
            )}
          </p>
          <details>
            <summary>{t("Transaction details")}</summary>
            <dl>
              <dt>{t("Swap execution budget")}</dt>
              <dd>{SWAP_EXECUTION_BUDGET.toLocaleString()}</dd>
              <dt>{t("Queue execution budget")}</dt>
              <dd>{QUEUE_EXECUTION_BUDGET.toLocaleString()}</dd>
              <dt>{t("Recipient Thruput address")}</dt>
              <dd className="Thruput__address">{account}</dd>
              <dt>{t("Allowance spender")}</dt>
              <dd className="Thruput__address">{quote.deployment.handler}</dd>
              <dt>{t("Swap router")}</dt>
              <dd className="Thruput__address">{quote.deployment.router}</dd>
              <dt>{t("Queue driver")}</dt>
              <dd className="Thruput__address">{quote.deployment.driver}</dd>
            </dl>
          </details>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={busy}
            onClick={() => {
              void run(async () => {
                const confirmed = quote;
                setQuote(undefined);
                await thruputRequest(ThruputUiAction.SWAP_CONFIRM, {
                  account,
                  id: confirmed.id,
                  accepted: true,
                });
                await onChanged();
              });
            }}
          >
            {busy ? t("Working…") : t("Confirm swap")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => setQuote(undefined)}
          >
            {t("Back")}
          </Button>
        </section>
      ) : null}
      {info?.records.map((record) => (
        <section className="ThruputSwap__record" key={record.id}>
          <h2>{statuses[record.phase]}</h2>
          {!currentDeployment(record) ? (
            <p className="Thruput__muted">
              {t("Different or unavailable swap deployment")}
            </p>
          ) : null}
          <p>
            {formatUnits(
              BigInt(record.quote.amountIn),
              record.quote.deployment.tokens[record.quote.inputIndex].decimals,
            )}{" "}
            {record.quote.deployment.tokens[record.quote.inputIndex].symbol} →{" "}
            {record.quote.deployment.tokens[1 - record.quote.inputIndex].symbol}
          </p>
          {record.outputAmount ? (
            <p>
              {t("Received {{amount}} {{symbol}}", {
                amount: formatUnits(
                  BigInt(record.outputAmount),
                  record.quote.deployment.tokens[1 - record.quote.inputIndex]
                    .decimals,
                ),
                symbol:
                  record.quote.deployment.tokens[1 - record.quote.inputIndex]
                    .symbol,
              })}
            </p>
          ) : null}
          {record.diagnostic ? (
            <p role="status" className="Thruput__notice">
              {t(record.diagnostic)}
            </p>
          ) : null}
          {record.phase === SwapPhase.FAILED &&
          BigInt(record.quote.allowanceIncrease) > 0n ? (
            <p className="Thruput__muted">
              {t(
                "If the swap request committed, its token allowance may remain after a failed swap.",
              )}
            </p>
          ) : null}
          <details>
            <summary>{t("Transaction details")}</summary>
            {record.enqueueHash ? (
              <p className="Thruput__address">{record.enqueueHash}</p>
            ) : null}
            {record.processingHashes.map((hash) => (
              <p className="Thruput__address" key={hash}>
                {hash}
              </p>
            ))}
            {record.requestId ? (
              <p className="Thruput__address">{record.requestId}</p>
            ) : null}
          </details>
          {!isSwapTerminal(record) ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void run(refresh);
              }}
            >
              {t("Check status")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || record.running}
              onClick={() => {
                void run(async () => {
                  await thruputRequest(ThruputUiAction.SWAP_DISMISS, {
                    account,
                    id: record.id,
                  });
                });
              }}
            >
              {t("Remove record")}
            </Button>
          )}
          {[SwapPhase.ENQUEUE_UNKNOWN, SwapPhase.PROCESSING_UNKNOWN].includes(
            record.phase,
          ) &&
          !record.running &&
          currentDeployment(record) ? (
            retryId === record.id ? (
              <>
                <p>
                  {t(
                    "Resend the same signed transaction. If the swap request commits, its first queue-processing transaction is also authorized. No replacement swap is created.",
                  )}
                </p>
                <p>
                  {t("Minimum received")}:{" "}
                  {formatUnits(
                    BigInt(record.quote.minimumOut),
                    record.quote.deployment.tokens[1 - record.quote.inputIndex]
                      .decimals,
                  )}{" "}
                  {
                    record.quote.deployment.tokens[1 - record.quote.inputIndex]
                      .symbol
                  }
                </p>
                <Button
                  type="button"
                  size="md"
                  variant="primary"
                  disabled={busy}
                  onClick={() => {
                    void run(async () => {
                      setRetryId(undefined);
                      await thruputRequest(ThruputUiAction.SWAP_RETRY, {
                        account,
                        id: record.id,
                        accepted: true,
                      });
                      await onChanged();
                    });
                  }}
                >
                  {t("Retry original transaction")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setRetryId(undefined)}
                >
                  {t("Cancel")}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setRetryId(record.id)}
              >
                {t("Review original transaction")}
              </Button>
            )
          ) : null}
          {record.phase === SwapPhase.QUEUED &&
          !record.running &&
          currentDeployment(record) ? (
            resumeId === record.id ? (
              <>
                <p>
                  {t(
                    "Confirm one queue-processing transaction for the original swap. This does not submit another swap request.",
                  )}
                </p>
                <Button
                  type="button"
                  size="md"
                  variant="primary"
                  disabled={busy}
                  onClick={() => {
                    void run(async () => {
                      setResumeId(undefined);
                      await thruputRequest(ThruputUiAction.SWAP_RESUME, {
                        account,
                        id: record.id,
                        accepted: true,
                      });
                      await onChanged();
                    });
                  }}
                >
                  {t("Confirm queue processing")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setResumeId(undefined)}
                >
                  {t("Cancel")}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setResumeId(record.id)}
              >
                {t("Review queue processing")}
              </Button>
            )
          ) : null}
        </section>
      ))}
    </section>
  );
};
