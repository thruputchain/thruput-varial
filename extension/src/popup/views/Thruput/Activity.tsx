import React from "react";
import { useTranslation } from "react-i18next";

import { View } from "popup/basics/layout/View";
import type { ThruputAccount } from "thruput/accounts";
import type { ThruputState } from "thruput/types";

import { ThruputActivityList } from "./ActivityList";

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
  return (
    <>
      <View.AppHeader pageTitle={t("Activity")} isFloating />
      <View.Content hasNoTopPadding hasNoBottomPadding>
        <div className="AccountHistory" data-testid="thruput-activity">
          <ThruputActivityList wallet={wallet} account={account} />
        </div>
      </View.Content>
    </>
  );
};
