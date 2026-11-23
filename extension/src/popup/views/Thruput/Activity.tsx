import React, { useCallback, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, CopyText, Icon, Notification } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { Shimmer } from "popup/components/Shimmer";
import { loadThruputWallet } from "popup/ducks/thruput";
import { openTab } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { mergeThruputHistory } from "thruput/history";
import {
  ThruputHistoryKind,
  ThruputOutcome,
  ThruputUiAction,
  type ThruputHistoryPage,
  type ThruputOutgoing,
  type ThruputState,
} from "thruput/types";

import {
  errorText,
  explorerLink,
  formatBalance,
  networkLabel,
  tokenLabel,
} from "./helpers";

const recordKey = (record: ThruputOutgoing) =>
  `${record.networkHash}:${record.hash}`;

const shortHash = (hash: string) => `${hash.slice(0, 6)}…${hash.slice(-6)}`;

/** A short hash that copies the full hash, for example to check it elsewhere. */
const HashLabel = ({ hash }: { hash: string }) => (
  <CopyText textToCopy={hash}>
    <button type="button" className="ThruputActivity__hash" title={hash}>
      {shortHash(hash)}
      <Icon.Copy01 />
    </button>
  </CopyText>
);

export const ThruputActivity = ({
  wallet,
  account,
}: {
  wallet: ThruputState;
  account: ThruputAccount;
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const [history, setHistory] = useState<ThruputHistoryPage>();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [acknowledged, setAcknowledged] = useState<string[]>([]);

  const outcomeLabel = {
    [ThruputOutcome.UNKNOWN]: t("Outcome unknown"),
    [ThruputOutcome.SUBMITTED]: t("Awaiting confirmation"),
    [ThruputOutcome.CONFIRMED]: t("Confirmed"),
    [ThruputOutcome.FAILED]: t("Execution failed"),
  };
  const outgoing = wallet.outgoing.filter(
    (record) => record.account === account.address,
  );

  const loadHistory = useCallback(
    async (previous?: ThruputHistoryPage) => {
      setIsLoading(true);
      setError("");
      try {
        const page = await thruputRequest<ThruputHistoryPage>(
          ThruputUiAction.HISTORY,
          {
            account: account.address,
            networkHash: wallet.networkHash,
            ...(previous ? { cursors: previous.cursors } : {}),
          },
        );
        setHistory({
          ...page,
          rows: mergeThruputHistory(previous?.rows ?? [], page.rows),
        });
      } catch (cause) {
        setError(errorText(t, cause));
      } finally {
        setIsLoading(false);
      }
    },
    [account.address, wallet.networkHash, t],
  );

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
      await dispatch(loadThruputWallet());
    } catch (cause) {
      setError(errorText(t, cause));
    }
  };

  // A sent record keeps the network it was sent on, which can differ from
  // the current one.
  // Records from another network, or from before a reset, say so.
  const recordOrigin = (record: ThruputOutgoing) => {
    if (record.network !== wallet.network)
      return t("Sent on {{network}}", {
        network: networkLabel(t, record.network),
      });
    if (record.networkHash !== wallet.networkHash)
      return t("Sent before the network reset");
    return "";
  };

  const explorerButton = (hash: string, network = wallet.network) => {
    const url = explorerLink(network, "tx", hash);
    return url ? (
      <button
        type="button"
        className="ThruputActivity__link"
        aria-label={t("View on explorer")}
        onClick={() => openTab(url)}
      >
        <Icon.LinkExternal01 />
      </button>
    ) : null;
  };

  return (
    <>
      <View.AppHeader pageTitle={t("Activity")} />
      <View.Content hasNoTopPadding>
        <div className="ThruputActivity">
          {error ? (
            <Notification variant="error" title={error}>
              {/* Without a first page there is no Load more to retry with. */}
              {!history && !isLoading ? (
                <Button
                  size="sm"
                  variant="tertiary"
                  onClick={() => void loadHistory()}
                >
                  {t("Try again")}
                </Button>
              ) : null}
            </Notification>
          ) : null}

          {outgoing.length ? (
            <section aria-labelledby="thruput-sent-title">
              <h2 id="thruput-sent-title" className="ThruputActivity__title">
                {t("Sent from this wallet")}
              </h2>
              <div className="ThruputActivity__note">
                {t(
                  "Submission is not confirmation. Check the original hash before sending a replacement.",
                )}
              </div>
              {outgoing.map((record) => (
                <div className="ThruputActivity__row" key={recordKey(record)}>
                  <div className="ThruputActivity__main">
                    <span
                      className={`ThruputActivity__status ThruputActivity__status--${record.outcome}`}
                    >
                      {outcomeLabel[record.outcome]}
                    </span>
                    <HashLabel hash={record.hash} />
                    {explorerButton(record.hash, record.network)}
                  </div>
                  {recordOrigin(record) ? (
                    <div className="ThruputActivity__note">
                      {recordOrigin(record)}
                    </div>
                  ) : null}
                  {record.diagnostic ? (
                    <div className="ThruputActivity__note">
                      {record.diagnostic}
                    </div>
                  ) : null}
                  <div className="ThruputActivity__actions">
                    <Button
                      size="sm"
                      variant="tertiary"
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
                  </div>
                  <details className="ThruputActivity__remove">
                    <summary>{t("Remove recovery record")}</summary>
                    <label className="ThruputActivity__ack">
                      <input
                        type="checkbox"
                        checked={acknowledged.includes(recordKey(record))}
                        onChange={(event) =>
                          setAcknowledged(
                            event.target.checked
                              ? [...acknowledged, recordKey(record)]
                              : acknowledged.filter(
                                  (key) => key !== recordKey(record),
                                ),
                          )
                        }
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
                      disabled={!acknowledged.includes(recordKey(record))}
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
              ))}
            </section>
          ) : null}

          <section aria-labelledby="thruput-history-title">
            <h2 id="thruput-history-title" className="ThruputActivity__title">
              {t("Recent activity")}
            </h2>
            <div className="ThruputActivity__note">
              {t(
                "Shows recent account transactions and incoming transfers for tracked tokens. This is not a complete portfolio history.",
              )}
            </div>
            {!history && isLoading ? (
              <Shimmer width="100%" height="3rem" />
            ) : null}
            {history && !history.rows.length ? (
              <div className="ThruputActivity__note">
                {t("No activity yet.")}
              </div>
            ) : null}
            {history?.rows.map((row) => (
              <div className="ThruputActivity__row" key={row.id}>
                <div className="ThruputActivity__main">
                  <span>
                    {row.kind === ThruputHistoryKind.RECEIVED &&
                    row.token &&
                    row.rawAmount !== undefined
                      ? t("Received {{amount}} {{symbol}}", {
                          amount: formatBalance(
                            row.rawAmount,
                            row.token.decimals,
                          ),
                          symbol: tokenLabel(t, row.token),
                        })
                      : t("Account transaction at block {{height}}", {
                          height: row.height,
                        })}
                  </span>
                  {explorerButton(row.hash)}
                </div>
                <HashLabel hash={row.hash} />
              </div>
            ))}
            {history?.unavailable.length ? (
              <div className="ThruputActivity__note">
                {t("Some transfer history is unavailable.")}
              </div>
            ) : null}
            {history?.hasMore ? (
              <Button
                size="sm"
                variant="tertiary"
                isLoading={isLoading}
                disabled={isLoading}
                onClick={() => loadHistory(history)}
              >
                {t("Load more")}
              </Button>
            ) : null}
          </section>
        </div>
      </View.Content>
    </>
  );
};
