import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Icon, Loader } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import IconFail from "popup/assets/icon-fail.svg?react";
import type { ThruputPreparedTransfer } from "thruput/types";

import { TransactionDetails, transferUnit } from "./TransactionReview";

import "popup/components/InternalTransaction/ReviewTransaction/styles.scss";
import "popup/components/InternalTransaction/SubmitTransaction/styles.scss";
import "popup/components/InternalTransaction/SubmitFail/styles.scss";

/** The token badge or the recipient's identicon, as rendered by the caller. */
interface SendParties {
  tokenIcon: React.ReactNode;
  recipientIcon: React.ReactNode;
  recipientLabel: string;
}

/**
 * The amount and recipient as the background decoded them from the prepared
 * transaction, never as the user typed them.
 */
export const reviewedTransfer = (
  t: (key: string) => string,
  prepared: ThruputPreparedTransfer,
) => {
  const call = prepared.review.calls[0];
  return call?.transfer?.displayAmount
    ? `${call.transfer.displayAmount} ${transferUnit(t, call)}`
    : "";
};

/** Varial's "Review send" sheet, for a transfer that the wallet prepared. */
export const ThruputReviewSend = ({
  prepared,
  networkName,
  tokenIcon,
  recipientIcon,
  recipientLabel,
  onCancel,
  onConfirm,
}: SendParties & {
  prepared: ThruputPreparedTransfer;
  networkName: string;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const { t } = useTranslation();
  const [isOnDetailsPane, setIsOnDetailsPane] = useState(false);

  return (
    <SheetLayout
      header={
        isOnDetailsPane ? (
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={t("Transaction details")}
            onClose={() => setIsOnDetailsPane(false)}
          />
        ) : undefined
      }
      footer={
        isOnDetailsPane ? undefined : (
          <div className="ReviewTx__Actions">
            <div className="ReviewTx__Actions__Row">
              <Button
                size="lg"
                isFullWidth
                isRounded
                variant="tertiary"
                data-testid="thruput-send-cancel"
                onClick={(event) => {
                  event.preventDefault();
                  onCancel();
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                size="lg"
                isFullWidth
                isRounded
                variant="secondary"
                data-testid="thruput-send-confirm"
                onClick={(event) => {
                  event.preventDefault();
                  onConfirm();
                }}
              >
                {t("Confirm")}
              </Button>
            </div>
          </div>
        )
      }
    >
      <div className="ReviewTx" data-testid="thruput-send-review">
        {isOnDetailsPane ? (
          <TransactionDetails
            review={prepared.review}
            networkHash={prepared.networkHash}
            canSimulate={false}
            isSimulating={false}
            onSimulate={() => {}}
          />
        ) : (
          <>
            <div className="ReviewTx__Header">
              <SheetHeader
                title={t("Review send")}
                layout={SheetHeaderLayout.Centered}
              />
            </div>
            <div className="ReviewTx__Summary">
              <div className="ReviewTx__Summary__title">
                {t("You are sending")}
              </div>
              <div className="ReviewTx__SendSummary">
                <div className="ReviewTx__SendAsset">
                  {tokenIcon}
                  <div
                    className="ReviewTx__SendAssetDetails"
                    data-testid="thruput-review-amount"
                  >
                    <span>{reviewedTransfer(t, prepared)}</span>
                  </div>
                </div>
                <div className="ReviewTx__Divider">
                  <Icon.ChevronDownDouble />
                </div>
                <div className="ReviewTx__SendDestination">
                  {recipientIcon}
                  <div className="ReviewTx__SendDestinationDetails">
                    <span className="ReviewTx__SendDestinationDetails__label">
                      {t("To")}
                    </span>
                    <span data-testid="thruput-review-recipient">
                      {recipientLabel}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <div className="ReviewTx__Details">
              <div className="ReviewTx__Details__Row">
                <div className="ReviewTx__Details__Row__Title">
                  <Icon.Globe02 />
                  {t("Network")}
                </div>
                <div className="ReviewTx__Details__Row__Value">
                  {networkName}
                </div>
              </div>
              <div className="ReviewTx__Details__Row">
                <div className="ReviewTx__Details__Row__Title">
                  <Icon.Route />
                  {t("Fee")}
                </div>
                <div
                  className="ReviewTx__Details__Row__Value"
                  data-testid="thruput-review-fee"
                >
                  {t("None")}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="ReviewTx__TxDetailsBtn"
              data-testid="thruput-transaction-details-button"
              onClick={() => setIsOnDetailsPane(true)}
            >
              <Icon.List />
              <span>{t("Transaction details")}</span>
            </button>
          </>
        )}
      </div>
    </SheetLayout>
  );
};

/** Varial's "Sending" and "Sent!" screen. */
export const ThruputSending = ({
  amountLabel,
  tokenIcon,
  recipientIcon,
  recipientLabel,
  isSent,
  explorer,
  onViewTransaction,
  onDone,
}: SendParties & {
  amountLabel: string;
  isSent: boolean;
  explorer: string | null;
  onViewTransaction: () => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <View.Content
      contentFooter={
        <div className="SendingTransaction__Footer">
          {isSent ? (
            <>
              {explorer ? (
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="tertiary"
                  onClick={onViewTransaction}
                >
                  {t("View transaction")}
                </Button>
              ) : null}
              <div className="SendingTransaction__Footer__Done">
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="secondary"
                  data-testid="thruput-send-done"
                  onClick={onDone}
                >
                  {t("Done")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="SendingTransaction__Footer__Subtext">
                {t(
                  "You can close this screen, your transaction should be complete in less than a minute.",
                )}
              </div>
              <Button
                size="lg"
                isFullWidth
                isRounded
                variant="tertiary"
                onClick={(event) => {
                  event.preventDefault();
                  window.close();
                }}
              >
                {t("Close")}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="SendingTransaction" data-testid="thruput-sending">
        <div className="SendingTransaction__Title">
          {isSent ? (
            <>
              <Icon.CheckCircle className="SendingTransaction__Title__Success" />
              <span>{t("Sent!")}</span>
            </>
          ) : (
            <>
              <Loader size="2rem" />
              <span>{t("Sending")}</span>
            </>
          )}
        </div>
        <div className="SendingTransaction__Summary">
          <div className="SendingTransaction__Summary__Assets">
            {tokenIcon}
            <div className="SendingTransaction__Summary__Assets__Divider">
              <Icon.ChevronRightDouble />
            </div>
            {recipientIcon}
          </div>
          <div className="SendingTransaction__Summary__Description">
            <span className="SendingTransaction__Summary__Description__Label">
              {`${amountLabel} `}
            </span>
            <span className="SendingTransaction__Summary__Description__Label Verb">
              {`${isSent ? t("was sent to") : t("to")} `}
            </span>
            <span className="SendingTransaction__Summary__Description__Label">
              {recipientLabel}
            </span>
          </div>
        </div>
      </div>
    </View.Content>
  );
};

/**
 * Varial's failed-send screen: the send was not broadcast, or it failed on the
 * network.
 */
export const ThruputSendFailed = ({
  error,
  onDone,
}: {
  error: string;
  onDone: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <View.AppHeader pageTitle={t("Error")} />
      <View.Content>
        <div
          className="SubmitResult__content"
          data-testid="thruput-send-failed"
        >
          <div className="SubmitResult__amount">{error}</div>
          <div className="SubmitResult__icon SubmitResult__fail">
            <IconFail role="img" aria-label={t("Icon Fail")} />
          </div>
        </div>
      </View.Content>
      <View.Footer>
        <Button isFullWidth variant="tertiary" size="md" onClick={onDone}>
          {t("Got it")}
        </Button>
      </View.Footer>
    </>
  );
};
