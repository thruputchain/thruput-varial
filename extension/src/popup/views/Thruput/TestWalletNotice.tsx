import React from "react";
import { Icon, Text } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import "popup/components/RebrandNotice/styles.scss";

/**
 * Says on the welcome screen that Thruput Varial is a test wallet. It uses
 * the layout of Varial's rebrand notice, under it.
 */
export const TestWalletNotice = () => {
  const { t } = useTranslation();
  return (
    <div
      className="RebrandNotice RebrandNotice--md"
      data-testid="test-wallet-notice"
    >
      <Icon.AlertTriangle className="RebrandNotice__icon" aria-hidden="true" />
      <Text as="span" size="md" weight="medium">
        {t(
          "For Stellar Testnet, Futurenet and Thruput only. Use a new recovery phrase, not one that holds real funds.",
        )}
      </Text>
    </div>
  );
};
