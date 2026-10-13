import React, { useState } from "react";
import { Button } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { formatUnits } from "@groundhogchain/client";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";
import { isSwapTerminal } from "thruput/swap/record";
import { swapDeploymentKey } from "thruput/swap/deployment";
import { SwapPhase, type SwapInfo } from "thruput/swap/types";

export const SwapRecords = ({
  info,
  account,
  busy,
  run,
  refresh,
  onChanged,
}: {
  info: SwapInfo;
  account: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  onChanged: () => Promise<void>;
}) => {
  const { t } = useTranslation();
  const [resumeId, setResumeId] = useState<string>();
  const [retryId, setRetryId] = useState<string>();
  const statuses = {
    [SwapPhase.REVIEWED]: t("Preparing swap"),
    [SwapPhase.ENQUEUE_UNKNOWN]: t("Checking swap submission"),
    [SwapPhase.QUEUED]: t("Queued for execution"),
    [SwapPhase.PROCESSING_UNKNOWN]: t("Checking queue processing"),
    [SwapPhase.COMPLETED]: t("Swap completed"),
    [SwapPhase.FAILED]: t("Swap failed"),
  };
  return (
    <>
      {info.records.map((record) => {
        const { quote } = record;
        const input = quote.deployment.tokens[quote.inputIndex];
        const output = quote.deployment.tokens[1 - quote.inputIndex];
        const available = info.pools.some(
          (pool) =>
            pool.balances !== null &&
            swapDeploymentKey(pool.deployment) ===
              swapDeploymentKey(quote.deployment),
        );
        return (
          <section className="ThruputSwap__record" key={record.id}>
            <h2>{statuses[record.phase]}</h2>
            {!available ? (
              <p className="Thruput__muted">
                {t("Different or unavailable swap deployment")}
              </p>
            ) : null}
            <p>
              {formatUnits(BigInt(quote.amountIn), input.decimals)}{" "}
              {input.symbol} → {output.symbol}
            </p>
            {record.outputAmount ? (
              <p>
                {t("Received {{amount}} {{symbol}}", {
                  amount: formatUnits(
                    BigInt(record.outputAmount),
                    output.decimals,
                  ),
                  symbol: output.symbol,
                })}
              </p>
            ) : null}
            {record.diagnostic ? (
              <p role="status" className="Thruput__notice">
                {t(record.diagnostic)}
              </p>
            ) : null}
            {record.phase === SwapPhase.FAILED &&
            BigInt(quote.allowanceIncrease) > 0n ? (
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
            available ? (
              retryId === record.id ? (
                <>
                  <p>
                    {t(
                      "Resend the same signed transaction. If the swap request commits, its first queue-processing transaction is also authorized. No replacement swap is created.",
                    )}
                  </p>
                  <p>
                    {t("Minimum received")}:{" "}
                    {formatUnits(BigInt(quote.minimumOut), output.decimals)}{" "}
                    {output.symbol}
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
            available ? (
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
        );
      })}
    </>
  );
};
