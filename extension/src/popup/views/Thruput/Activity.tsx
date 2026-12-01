import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, Notification, Text } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { Loading } from "popup/components/Loading";
import { SlideupModal } from "popup/components/SlideupModal";
import { loadThruputWallet } from "popup/ducks/thruput";
import { getMonthLabel } from "popup/helpers/getMonthLabel";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { mergeThruputHistory } from "thruput/history";
import {
  ThruputUiAction,
  type ThruputHistoryPage,
  type ThruputState,
} from "thruput/types";

import { ActivityDetail } from "./ActivityDetail";
import { ActivityItem } from "./ActivityItem";
import { buildActivityItems, groupActivityByMonth } from "./activityItems";
import { errorText } from "./helpers";

import "popup/views/AccountHistory/styles.scss";

/**
 * Thruput activity in the layout of Varial's Activity: rows grouped by month,
 * and a detail sheet for each row.
 */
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
  const [activeId, setActiveId] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (previous?: ThruputHistoryPage) => {
      setIsLoading(true);
      setError("");
      try {
        const page = await thruputRequest(ThruputUiAction.HISTORY, {
          account: account.address,
          networkHash: wallet.networkHash,
          ...(previous ? { cursors: previous.cursors } : {}),
        });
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

  const items = useMemo(
    () =>
      buildActivityItems(
        history?.rows ?? [],
        wallet.outgoing.filter((record) => record.account === account.address),
        wallet.networkHash,
      ),
    [history, wallet.outgoing, wallet.networkHash, account.address],
  );
  const sections = groupActivityByMonth(items);
  const activeItem = items.find((item) => item.id === activeId);

  if (!history && isLoading) return <Loading />;

  return (
    <>
      <View.AppHeader pageTitle={t("Activity")} isFloating />
      <View.Content hasNoTopPadding>
        <div className="AccountHistory" data-testid="thruput-activity">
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
          {sections.map((section) => (
            <div key={section.monthYear} className="AccountHistory__list">
              {section.monthYear ? (
                <Text
                  as="div"
                  size="sm"
                  addlClassName="AccountHistory__section-header"
                >
                  {getMonthLabel(Number(section.monthYear.split(":")[0]))}
                </Text>
              ) : null}
              <div className="AccountHistory__list">
                {section.items.map((item) => (
                  <ActivityItem
                    key={item.id}
                    item={item}
                    onOpen={setActiveId}
                  />
                ))}
              </div>
            </div>
          ))}
          {history && !items.length && !history.hasMore ? (
            <div>{t("No transactions to show")}</div>
          ) : null}
          {history?.unavailable.length ? (
            <div className="ThruputActivity__note">
              {t("Some transfer history is unavailable.")}
            </div>
          ) : null}
          {history?.hasMore ? (
            <Button
              size="md"
              variant="tertiary"
              isFullWidth
              isLoading={isLoading}
              disabled={isLoading}
              onClick={() => loadHistory(history)}
            >
              {items.length ? t("Load more") : t("Search older activity")}
            </Button>
          ) : null}
          {/* Says which transfers the list can include. */}
          {history ? (
            <div className="ThruputActivity__note">
              {t(
                "Shows recent account transactions and incoming transfers for tracked tokens. This is not a complete portfolio history.",
              )}
            </div>
          ) : null}
        </div>
      </View.Content>
      <SlideupModal
        isModalOpen={!!activeItem}
        setIsModalOpen={() => setActiveId(null)}
        ariaLabel={t("Transaction details")}
      >
        {activeItem ? (
          <ActivityDetail
            // New state for each row: an acknowledgement never carries over.
            key={activeItem.id}
            item={activeItem}
            wallet={wallet}
            onChanged={() => dispatch(loadThruputWallet())}
          />
        ) : (
          <div />
        )}
      </SlideupModal>
    </>
  );
};
