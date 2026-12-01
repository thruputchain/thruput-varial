import React from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Icon, Text } from "@stellar/design-system";

import { HOG_TOKEN } from "thruput/networks";
import { ThruputHistoryKind, ThruputOutcome } from "thruput/types";

import {
  shortDate,
  ThruputActivityStatus,
  type ThruputActivityItem,
} from "./activityItems";
import { formatBalance, tokenBadge } from "./helpers";

import "popup/components/accountHistory/HistoryItem/styles.scss";

/** The label, the action and its icon, and the amount of an activity row. */
export const describeActivityItem = (
  t: TFunction,
  item: ThruputActivityItem,
) => {
  const title = item.token ? item.token.symbol : t("Transaction");
  const amount =
    item.token &&
    item.rawAmount !== undefined &&
    item.status !== ThruputActivityStatus.FAILED
      ? `${item.kind === ThruputHistoryKind.RECEIVED ? "+" : "-"}${formatBalance(
          item.rawAmount,
          item.token.decimals,
        )} ${item.token.symbol}`
      : null;
  if (item.status === ThruputActivityStatus.PENDING)
    return {
      title,
      amount,
      action:
        item.record?.outcome === ThruputOutcome.SUBMITTED
          ? t("Awaiting confirmation")
          : t("Outcome unknown"),
      actionIcon: <Icon.ClockRefresh />,
    };
  if (item.status === ThruputActivityStatus.FAILED)
    return {
      title,
      amount: null,
      action: t("Failed"),
      actionIcon: <Icon.AlertCircle />,
    };
  if (item.kind === ThruputHistoryKind.RECEIVED)
    return {
      title,
      amount,
      action: t("Received"),
      actionIcon: <Icon.ArrowCircleDown />,
    };
  if (item.kind === ThruputHistoryKind.SENT)
    return {
      title,
      amount,
      action: t("Sent"),
      actionIcon: <Icon.ArrowCircleUp />,
    };
  return {
    title,
    amount: null,
    action: t("Interacted"),
    actionIcon: <Icon.FileCode02 />,
  };
};

/** The token badge, or an icon for a transaction that is not a transfer. */
export const ActivityIcon = ({ item }: { item: ThruputActivityItem }) => {
  if (item.status === ThruputActivityStatus.FAILED)
    return (
      <div className="HistoryItem__icon__bordered">
        <Icon.FileCode02 />
        <div className="HistoryItem__icon__small HistoryItem--failed">
          <Icon.XCircle />
        </div>
      </div>
    );
  if (item.token)
    return (
      <span
        className={`ThruputTokenRow__badge${item.token.address === HOG_TOKEN.address ? " ThruputTokenRow__badge--native" : ""}`}
        aria-hidden="true"
      >
        {tokenBadge(item.token)}
      </span>
    );
  return (
    <div className="HistoryItem__icon__bordered">
      <Icon.FileCode02 />
    </div>
  );
};

/** A Thruput activity row, with the markup and styles of Varial's HistoryItem. */
export const ActivityItem = ({
  item,
  onOpen,
}: {
  item: ThruputActivityItem;
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation();
  const { title, amount, action, actionIcon } = describeActivityItem(t, item);
  return (
    <div
      data-testid="thruput-history-item"
      className="HistoryItem"
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onOpen(item.id);
      }}
    >
      <div className="HistoryItem__row">
        <div className="HistoryItem__row HistoryItem--space-between">
          <div className="HistoryItem__row">
            <div className="HistoryItem__icon">
              <ActivityIcon item={item} />
            </div>
            <Text
              as="div"
              size="md"
              weight="regular"
              addlClassName="HistoryItem__description"
            >
              <span>{title}</span>
              <Text
                as="div"
                size="xs"
                weight="regular"
                addlClassName="HistoryItem--action"
              >
                <div className="HistoryItem__action-icon">{actionIcon}</div>
                {action}
              </Text>
            </Text>
          </div>
          <div
            className={`HistoryItem__amount ${amount?.startsWith("+") ? "credit" : "debit"}`}
          >
            {amount ? (
              <span className="HistoryItem--amount">{amount}</span>
            ) : null}
            {item.time !== undefined ? (
              <Text
                as="div"
                size="xs"
                weight="regular"
                addlClassName="HistoryItem--date"
              >
                {shortDate(item.time)}
              </Text>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
