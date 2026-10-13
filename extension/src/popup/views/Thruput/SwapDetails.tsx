import React from "react";
import { useTranslation } from "react-i18next";
import { formatUnits } from "@groundhogchain/client";
import {
  SWAP_EXECUTION_BUDGET,
  QUEUE_EXECUTION_BUDGET,
  type SwapQuote,
} from "thruput/swap/types";

export const SwapDetails = ({ quote }: { quote?: SwapQuote }) => {
  const { t } = useTranslation();
  return (
    <div className="ThruputSwap__details">
      <dl>
        <dt>{t("Minimum received")}</dt>
        <dd>
          {quote
            ? `${formatUnits(BigInt(quote.minimumOut), quote.deployment.tokens[1 - quote.inputIndex].decimals)} ${quote.deployment.tokens[1 - quote.inputIndex].symbol}`
            : "—"}
        </dd>
        <dt>{t("Price impact")}</dt>
        <dd>
          {quote ? `${formatUnits(BigInt(quote.priceImpactBps), 2)}%` : "—"}
        </dd>
        <dt>{t("Pool fee")}</dt>
        <dd>{quote ? "0.3%" : "—"}</dd>
        <dt>{t("Allowance increase")}</dt>
        <dd>
          {quote
            ? `${formatUnits(BigInt(quote.allowanceIncrease), quote.deployment.tokens[quote.inputIndex].decimals)} ${quote.deployment.tokens[quote.inputIndex].symbol}`
            : "—"}
        </dd>
      </dl>
      <p className="Thruput__muted">
        {t(
          "Swap authorizes the token allowance shown and one separate queue-processing transaction.",
        )}
      </p>
      {quote ? (
        <details>
          <summary>{t("Transaction details")}</summary>
          <dl>
            <dt>{t("Network")}</dt>
            <dd>{t("Thruput Localnet")}</dd>
            <dt>{t("Recipient Thruput address")}</dt>
            <dd className="Thruput__address">{quote.account}</dd>
            <dt>{t("Allowance spender")}</dt>
            <dd className="Thruput__address">{quote.deployment.handler}</dd>
            <dt>{t("Swap router")}</dt>
            <dd className="Thruput__address">{quote.deployment.router}</dd>
            <dt>{t("Queue driver")}</dt>
            <dd className="Thruput__address">{quote.deployment.driver}</dd>
            <dt>{t("Swap execution budget")}</dt>
            <dd>{SWAP_EXECUTION_BUDGET.toLocaleString()}</dd>
            <dt>{t("Queue execution budget")}</dt>
            <dd>{QUEUE_EXECUTION_BUDGET.toLocaleString()}</dd>
          </dl>
        </details>
      ) : null}
    </div>
  );
};
