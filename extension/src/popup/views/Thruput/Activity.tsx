import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, Loader, Notification, Text } from "@stellar/design-system";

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

// Older pages load by themselves at the end of the list. After this many pages
// in a row that add no rows, the list waits for the user instead.
const MAX_EMPTY_PAGES = 3;

/**
 * Thruput activity in the layout of Varial's Activity: rows grouped by month,
 * and a detail sheet for each row. Varial shows the whole history at once;
 * Thruput history comes in pages, which load when the user reaches the end.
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
  // The cause of the last failed load. Its text is made at render, so a
  // language change does not load the history again.
  const [error, setError] = useState<unknown>();
  const [activeId, setActiveId] = useState<string | null>(null);
  // Pages in a row that added no rows.
  const [emptyPages, setEmptyPages] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  // Only the latest load may change the list.
  const lastLoad = useRef(0);

  const loadHistory = useCallback(
    async (previous?: ThruputHistoryPage) => {
      const load = ++lastLoad.current;
      setIsLoading(true);
      setError(undefined);
      try {
        const page = await thruputRequest(ThruputUiAction.HISTORY, {
          account: account.address,
          networkHash: wallet.networkHash,
          ...(previous ? { cursors: previous.cursors } : {}),
        });
        if (load !== lastLoad.current) return;
        const rows = mergeThruputHistory(previous?.rows ?? [], page.rows);
        setHistory({ ...page, rows });
        setEmptyPages((count) =>
          previous && rows.length === previous.rows.length ? count + 1 : 0,
        );
      } catch (cause) {
        if (load === lastLoad.current) setError(cause ?? true);
      } finally {
        if (load === lastLoad.current) setIsLoading(false);
      }
    },
    [account.address, wallet.networkHash],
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

  // Load the next page when the end of the list is on screen, unless the last
  // load failed or several pages in a row were empty. Without
  // IntersectionObserver, the user loads pages with the button.
  const canLoadMore = !!history?.hasMore && !isLoading;
  const canAutoLoad =
    canLoadMore &&
    error === undefined &&
    emptyPages < MAX_EMPTY_PAGES &&
    typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    const target = end.current;
    if (!canAutoLoad || !history || !target) return undefined;
    // A new observer reports at once, so a short list keeps loading too.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        void loadHistory(history);
      }
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [canAutoLoad, history, loadHistory]);
  const activeItem = items.find((item) => item.id === activeId);

  if (!history && isLoading) return <Loading />;

  return (
    <>
      <View.AppHeader pageTitle={t("Activity")} isFloating />
      <View.Content hasNoTopPadding hasNoBottomPadding>
        <div className="AccountHistory" data-testid="thruput-activity">
          {error !== undefined ? (
            <Notification variant="error" title={errorText(t, error)}>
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
          {/* Also while older pages remain, once loading has stopped. */}
          {history && !items.length && !isLoading ? (
            <div>{t("No transactions to show")}</div>
          ) : null}
          {history?.unavailable.length ? (
            <div className="ThruputActivity__note">
              {t("Some transfer history is unavailable.")}
            </div>
          ) : null}
          {history?.hasMore && isLoading ? (
            <div className="ThruputActivity__loader">
              <Loader size="2rem" />
            </div>
          ) : null}
          {canLoadMore && !canAutoLoad ? (
            <Button
              size="md"
              variant="tertiary"
              isFullWidth
              onClick={() => loadHistory(history)}
              data-testid="thruput-activity-load-more"
            >
              {items.length ? t("Load more") : t("Search older activity")}
            </Button>
          ) : null}
          <div ref={end} />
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
