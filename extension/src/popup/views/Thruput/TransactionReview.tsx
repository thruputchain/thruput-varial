import React from "react";
import { useTranslation } from "react-i18next";
import { Button, Icon } from "@stellar/design-system";

import type {
  ThruputCallReview,
  ThruputTransactionReview,
} from "thruput/transactions";
import { HOG_TOKEN } from "thruput/networks";

import { displayAddress, shortAddress } from "./helpers";

import "popup/views/SignTransaction/styles.scss";
import "popup/views/SignTransaction/Preview/Summary/styles.scss";
import "popup/components/signTransaction/Operations/styles.scss";

/** A long value as its first and last characters, such as "0x12…cdef". */
const shortValue = (value: string) =>
  value.length > 12 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;

/** The unit of a decoded transfer: the native token is never shown by symbol. */
export const transferUnit = (
  t: (key: string) => string,
  call: ThruputCallReview,
): string =>
  call.target === HOG_TOKEN.address
    ? t("Native tokens")
    : (call.transfer?.symbol ?? "");

const MetadataRow = ({
  icon,
  label,
  value,
  title,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  title?: string;
  testId?: string;
}) => (
  <div className="SignTransaction__Metadata__Row">
    <div className="SignTransaction__Metadata__Label">
      {icon}
      <span>{label}</span>
    </div>
    <div
      className="SignTransaction__Metadata__Value"
      title={title}
      data-testid={testId}
    >
      {value}
    </div>
  </div>
);

/**
 * The decoded calls of a transaction, as cards in the layout of Varial's sign
 * window. A transfer shows its amount and recipient; another call shows its
 * contract and entrypoint. These are decoded calls, not verified effects.
 */
export const TransactionCalls = ({
  review,
}: {
  review: ThruputTransactionReview;
}) => {
  const { t } = useTranslation();
  return (
    <>
      {review.deployment ? (
        <div
          className="SignTransaction__Metadata"
          data-testid="thruput-review-deployment"
        >
          <MetadataRow
            icon={<Icon.Upload01 />}
            label={t("Contract hash")}
            value={shortValue(review.deployment.contractHash)}
            title={review.deployment.contractHash}
          />
          <MetadataRow
            icon={<Icon.Coins01 />}
            label={t("Funding in Thruput token base units")}
            value={review.deployment.rawFunding}
          />
        </div>
      ) : null}
      {review.calls.map((call, index) => (
        <div
          className="SignTransaction__Metadata"
          key={index}
          data-testid="thruput-review-call"
        >
          {call.transfer ? (
            <>
              {call.transfer.displayAmount !== undefined ? (
                <MetadataRow
                  icon={<Icon.Coins01 />}
                  label={t("Amount")}
                  value={`${call.transfer.displayAmount} ${transferUnit(t, call)}`}
                  testId="thruput-review-amount"
                />
              ) : (
                <>
                  <MetadataRow
                    icon={<Icon.Cube02 />}
                    label={t("Contract")}
                    value={shortAddress(call.target)}
                    title={displayAddress(call.target)}
                  />
                  <MetadataRow
                    icon={<Icon.Coins01 />}
                    label={t("Amount in token base units")}
                    value={call.transfer.rawAmount}
                    testId="thruput-review-amount"
                  />
                </>
              )}
              <MetadataRow
                icon={<Icon.User01 />}
                label={t("To")}
                value={shortAddress(call.transfer.recipient)}
                title={displayAddress(call.transfer.recipient)}
                testId="thruput-review-recipient"
              />
            </>
          ) : (
            <>
              <MetadataRow
                icon={<Icon.Cube02 />}
                label={t("Contract")}
                value={shortAddress(call.target)}
                title={displayAddress(call.target)}
              />
              <MetadataRow
                icon={<Icon.CodeBrowser />}
                label={t("Entrypoint")}
                value={shortValue(call.entrypoint)}
                title={call.entrypoint}
              />
            </>
          )}
        </div>
      ))}
    </>
  );
};

const InfoRow = ({
  label,
  value,
  title,
}: {
  label: string;
  value: React.ReactNode;
  title?: string;
}) => (
  <div className="TxInfoBlock">
    <div className="TxInfoBlock__title">
      <p>{label}</p>
    </div>
    <p className="TxInfoBlock__value" title={title}>
      {value}
    </p>
  </div>
);

/**
 * A row of Varial's Operations list. A long value, such as an address or
 * hex data, goes under its label and wraps instead of being cut off.
 */
const Pair = ({
  label,
  value,
  isLong = false,
}: {
  label: string;
  value: React.ReactNode;
  isLong?: boolean;
}) => (
  <div
    className={`Operations__pair${isLong ? " ThruputReview__pair--long" : ""}`}
  >
    <div className="Operations__pair--key">{label}</div>
    <div className="Operations__pair--value">
      <span className="Operations__pair--value-text">{value}</span>
    </div>
  </div>
);

/**
 * Everything the wallet decoded from a transaction, in the layout of Varial's
 * "Transaction details" pane: a summary, then each call with its raw data.
 */
export const TransactionDetails = ({
  review,
  networkHash,
  canSimulate,
  isSimulating,
  simulation,
  onSimulate,
}: {
  review: ThruputTransactionReview;
  networkHash: string;
  canSimulate: boolean;
  isSimulating: boolean;
  simulation?: string;
  onSimulate: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <div
      className="SignTransaction__TransactionDetails"
      data-testid="thruput-transaction-details"
    >
      <div className="SignTransaction__TransactionDetails__Summary">
        <div className="TxInfo">
          <InfoRow
            label={t("Wallet method")}
            value={`DefaultWallet.${review.method}`}
          />
          <InfoRow
            label={t("Thruput address")}
            value={shortAddress(review.root)}
            title={displayAddress(review.root)}
          />
          <InfoRow label={t("Execution budget")} value={review.gasLimit} />
          <InfoRow label={t("Expires at block")} value={review.expiryHeight} />
          <InfoRow label={t("Transaction nonce")} value={review.nonce} />
          <InfoRow
            label={t("Network identity")}
            value={shortValue(networkHash)}
            title={networkHash}
          />
        </div>
      </div>
      <div className="Operations">
        {review.deployment ? (
          <div className="Operations--wrapper">
            <div className="Operations--header">
              <Icon.Upload01 />
              <span className="OpType">{t("Contract deployment")}</span>
            </div>
            <div className="Operations--item">
              <Pair
                label={t("Contract hash")}
                value={review.deployment.contractHash}
                isLong
              />
              <Pair
                label={t("Deployment nonce")}
                value={review.deployment.nonce}
              />
              <Pair
                label={t("Funding in Thruput token base units")}
                value={review.deployment.rawFunding}
              />
            </div>
          </div>
        ) : null}
        {review.calls.map((call, index) => (
          <div className="Operations--wrapper" key={index}>
            <div className="Operations--header">
              <Icon.Cube02 />
              <span className="OpType">
                {t("Call {{number}}", { number: index + 1 })}
              </span>
            </div>
            <div className="Operations--item">
              <Pair
                label={t("Contract")}
                value={displayAddress(call.target)}
                isLong
              />
              <Pair label={t("Entrypoint")} value={call.entrypoint} />
              <Pair label={t("Execution budget")} value={call.gasLimit} />
              {call.transfer ? (
                <>
                  {call.transfer.displayAmount !== undefined ? (
                    <Pair
                      label={t("Decoded transfer amount")}
                      isLong
                      value={`${call.transfer.displayAmount} ${transferUnit(t, call)}`}
                    />
                  ) : null}
                  <Pair
                    label={t("Decoded transfer recipient")}
                    value={displayAddress(call.transfer.recipient)}
                    isLong
                  />
                  <Pair
                    label={t("Amount in token base units")}
                    value={call.transfer.rawAmount}
                  />
                </>
              ) : null}
              <Pair label={t("Raw call data")} value={call.calldata} isLong />
            </div>
          </div>
        ))}
        {review.attachedContracts.length ? (
          <div className="Operations--wrapper">
            <div className="Operations--header">
              <Icon.CodeBrowser />
              <span className="OpType">{t("Attached contract code")}</span>
            </div>
            <div className="Operations--item">
              {review.attachedContracts.map((code, index) => (
                <Pair
                  key={index}
                  label={t("Contract {{number}}", { number: index + 1 })}
                  value={code}
                  isLong
                />
              ))}
            </div>
          </div>
        ) : null}
        <div className="Operations--wrapper">
          <Button
            type="button"
            size="md"
            variant="tertiary"
            isFullWidth
            isRounded
            isLoading={isSimulating}
            disabled={!canSimulate || isSimulating}
            onClick={onSimulate}
          >
            {t("Simulate invocation")}
          </Button>
          {simulation ? (
            <>
              <div className="Operations--header">
                <Icon.Terminal />
                <span className="OpType">{t("Simulation result")}</span>
              </div>
              <div className="Operations--item">
                <p className="ThruputReview__note">
                  {t(
                    "Simulation uses a snapshot. It does not guarantee submission or execution.",
                  )}
                </p>
                <pre className="ThruputReview__simulation">{simulation}</pre>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
