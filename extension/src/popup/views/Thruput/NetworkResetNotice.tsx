import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Notification } from "@stellar/design-system";

import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

import { errorText } from "./helpers";

/**
 * Shown when the RPC reports a network identity that does not match the saved
 * one. Futurenet and local nodes reset from time to time. The user must
 * confirm before the wallet trusts the new identity.
 */
export const NetworkResetNotice = ({
  networkName,
  onReset,
}: {
  networkName: string;
  onReset: () => Promise<void>;
}) => {
  const { t } = useTranslation();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const reset = async () => {
    setIsBusy(true);
    setError("");
    try {
      await thruputRequest(ThruputUiAction.RESET_NETWORK);
      await onReset();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div data-testid="thruput-network-reset">
      <Notification
        variant="warning"
        title={t("{{network}} was reset", { network: networkName })}
      >
        <p>
          {t(
            "The network has a new identity. Use the new network to continue. Your connected apps must connect again.",
          )}
        </p>
        {error ? <p role="alert">{error}</p> : null}
        <Button size="sm" variant="secondary" disabled={isBusy} onClick={reset}>
          {t("Use the new network")}
        </Button>
      </Notification>
    </div>
  );
};
