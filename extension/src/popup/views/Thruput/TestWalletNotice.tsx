import React from "react";
import { Icon, Text } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import "./testWalletNotice.scss";

/** Says on the welcome screen that Thruput Varial is a test wallet. */
export const TestWalletNotice = () => {
  const { t } = useTranslation();
  return (
    <div className="ThruputTestWalletNotice" data-testid="test-wallet-notice">
      <Icon.AlertTriangle aria-hidden="true" />
      <Text as="span" size="sm" weight="medium">
        {t(
          "For Stellar Testnet, Futurenet and Thruput only. Use a new recovery phrase, not one that holds real funds.",
        )}
      </Text>
    </div>
  );
};
