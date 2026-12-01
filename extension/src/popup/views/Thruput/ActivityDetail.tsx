import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Icon, Notification, Text } from "@stellar/design-system";

import { CopyValue } from "popup/components/CopyValue";
import { SheetLayout } from "popup/components/SheetLayout";
import { openTab } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputHistoryKind, ThruputUiAction } from "thruput/types";
import type { ThruputState } from "thruput/types";

import { ActivityIcon, describeActivityItem } from "./ActivityItem";
import {
  isUnresolved,
  ThruputActivityStatus,
  type ThruputActivityItem,
} from "./activityItems";
import {
  displayAddress,
  errorText,
  explorerLink,
  networkLabel,
  tokenAmount,
} from "./helpers";

import "popup/components/accountHistory/TransactionDetail/styles.scss";

const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-6)}`;

/** Varial's status colours, on `.Metadata__value`. */
const STATUS_CLASS: Partial<Record<ThruputActivityStatus, string>> = {
  [ThruputActivityStatus.SUCCEEDED]: "success",
  [ThruputActivityStatus.FAILED]: "failed",
};

const Metadata = ({
  icon,
  label,
  className,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  className?: string;
  children: React.ReactNode;
}) => (
  <div className="Metadata">
    <div className="Metadata__label">
      {icon}
      {label}
    </div>
    <div className={`Metadata__value${className ? ` ${className}` : ""}`}>
      {children}
    </div>
  </div>
);

/**
 * The details of one activity row, in the layout of Varial's transaction
 * details. A transfer that this wallet sent and that is not resolved yet
 * keeps its recovery actions here.
 */
export const ActivityDetail = ({
  item,
  wallet,
  onChanged,
}: {
  item: ThruputActivityItem;
  wallet: ThruputState;
  onChanged: () => Promise<unknown>;
}) => {
  const { t } = useTranslation();
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [isAcknowledged, setIsAcknowledged] = useState(false);
  const { title, amount, action, actionIcon } = describeActivityItem(t, item);
  const { record } = item;
  const network = record?.network ?? wallet.network;
  const explorer = explorerLink(network, "tx", item.hash);
  const date = item.time === undefined ? undefined : new Date(item.time);

  const run = async (request: () => Promise<unknown>) => {
    setIsBusy(true);
    setError("");
    try {
      await request();
      await onChanged();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  // A record from another network, or from before a reset, says so.
  const origin =
    record && record.network !== wallet.network
      ? t("Sent on {{network}}", {
          network: networkLabel(t, record.network, wallet.customNetworks),
        })
      : record && record.networkHash !== wallet.networkHash
        ? t("Sent before the network reset")
        : "";

  return (
    <SheetLayout
      data-testid="ThruputActivityDetail"
      footer={
        explorer ? (
          <Button
            size="lg"
            variant="secondary"
            isFullWidth
            isRounded
            icon={<Icon.LinkExternal01 />}
            iconPosition="right"
            onClick={() => openTab(explorer)}
          >
            {t("View on explorer")}
          </Button>
        ) : undefined
      }
    >
      <div className="TransactionDetailModal">
        <div className="TransactionDetailModal__title-row">
          <div className="TransactionDetailModal__icon">
            <ActivityIcon item={item} />
          </div>
          <div className="TransactionDetailModal__title-details">
            <div className="TransactionDetailModal__title">
              {/* As Varial titles a payment: "Received EURC". */}
              {amount ? `${action} ${title}` : title}
            </div>
            <Text
              as="div"
              size="xs"
              weight="regular"
              addlClassName="TransactionDetailModal__subtitle"
            >
              {actionIcon}
              <div className="TransactionDetailModal__subtitle-date">
                {date
                  ? `${date.toDateString()} • ${date.toLocaleTimeString()}`
                  : action}
              </div>
            </Text>
          </div>
        </div>
        {error ? <Notification variant="error" title={error} /> : null}
        {origin ? <div className="ThruputSheet__note">{origin}</div> : null}
        {record?.diagnostic ? (
          <div className="ThruputSheet__note">{record.diagnostic}</div>
        ) : null}
        <div className="TransactionDetailModal__metadata">
          <Metadata
            icon={<Icon.ClockCheck />}
            label={t("Status")}
            className={STATUS_CLASS[item.status]}
          >
            {
              {
                [ThruputActivityStatus.SUCCEEDED]: t("Success"),
                [ThruputActivityStatus.FAILED]: t("Failed"),
                [ThruputActivityStatus.PENDING]: action,
                [ThruputActivityStatus.UNKNOWN]: t("Unknown"),
              }[item.status]
            }
          </Metadata>
          {amount && item.token && item.rawAmount !== undefined ? (
            <Metadata icon={<Icon.Coins01 />} label={t("Amount")}>
              {tokenAmount(t, item.token, item.rawAmount, true)}
            </Metadata>
          ) : null}
          {item.counterparty ? (
            <Metadata
              icon={<Icon.User01 />}
              label={
                item.kind === ThruputHistoryKind.RECEIVED ? t("From") : t("To")
              }
            >
              <CopyValue
                value={displayAddress(item.counterparty)}
                displayValue={short(displayAddress(item.counterparty))}
              />
            </Metadata>
          ) : null}
          {item.height ? (
            <Metadata icon={<Icon.Hash02 />} label={t("Block")}>
              {item.height}
            </Metadata>
          ) : null}
          <Metadata icon={<Icon.File02 />} label={t("Transaction")}>
            <CopyValue value={item.hash} displayValue={short(item.hash)} />
          </Metadata>
        </div>
        {record && isUnresolved(record) ? (
          <div className="ThruputActivityDetail__recovery">
            <div className="ThruputSheet__note">
              {t(
                "Submission is not confirmation. Check the original hash before sending a replacement.",
              )}
            </div>
            <Button
              size="md"
              variant="tertiary"
              isFullWidth
              disabled={isBusy}
              onClick={() =>
                run(() =>
                  thruputRequest(ThruputUiAction.OBSERVE, {
                    hash: record.hash,
                    networkHash: record.networkHash,
                  }),
                )
              }
            >
              {t("Check status")}
            </Button>
            <details className="ThruputActivity__remove">
              <summary>{t("Remove recovery record")}</summary>
              <label className="ThruputActivity__ack">
                <input
                  type="checkbox"
                  checked={isAcknowledged}
                  onChange={(event) => setIsAcknowledged(event.target.checked)}
                />
                <span>
                  {t(
                    "I have checked this transaction and understand that an unresolved transfer may still execute.",
                  )}
                </span>
              </label>
              <Button
                size="sm"
                variant="secondary"
                disabled={!isAcknowledged || isBusy}
                onClick={() =>
                  run(() =>
                    thruputRequest(ThruputUiAction.ACKNOWLEDGE, {
                      hash: record.hash,
                      networkHash: record.networkHash,
                      confirmRisk: true,
                    }),
                  )
                }
              >
                {t("Remove record")}
              </Button>
            </details>
          </div>
        ) : null}
      </div>
    </SheetLayout>
  );
};
