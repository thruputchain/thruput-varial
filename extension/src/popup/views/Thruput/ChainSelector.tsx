import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Button, Notification } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { ROUTES } from "popup/constants/routes";
import { saveThruputMode, thruputModeSelector } from "popup/ducks/thruput";

import "./chainSelector.scss";

const useSwitchChain = () => {
  const dispatch = useDispatch<AppDispatch>();
  const [isSaving, setIsSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const switchChain = async (enabled: boolean) => {
    setIsSaving(true);
    setFailed(false);
    const result = await dispatch(saveThruputMode(enabled));
    const saved = saveThruputMode.fulfilled.match(result);
    setFailed(!saved);
    setIsSaving(false);
    return saved;
  };

  return { switchChain, isSaving, failed };
};

export const ChainSelector = ({ disabled = false }: { disabled?: boolean }) => {
  const { t } = useTranslation();
  const { isEnabled } = useSelector(thruputModeSelector);
  const { switchChain, isSaving, failed } = useSwitchChain();

  return (
    <>
      <div className="ChainSelector" role="group" aria-label={t("Chain")}>
        {[false, true].map((enabled) => (
          <button
            key={String(enabled)}
            type="button"
            aria-pressed={enabled === isEnabled}
            disabled={disabled || isSaving}
            onClick={() => {
              if (enabled !== isEnabled) void switchChain(enabled);
            }}
          >
            {enabled ? t("Thruput") : t("Stellar")}
          </button>
        ))}
      </div>
      {failed && (
        <Notification variant="error" title={t("Could not switch chains.")} />
      )}
    </>
  );
};

/** Settings is unreachable when the Thruput home cannot open. */
export const SwitchToStellar = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { switchChain, isSaving, failed } = useSwitchChain();

  return (
    <>
      <Button
        size="sm"
        variant="tertiary"
        disabled={isSaving}
        onClick={async () => {
          if (await switchChain(false))
            navigate(ROUTES.account, { replace: true });
        }}
      >
        {t("Switch to Stellar")}
      </Button>
      {failed && (
        <Notification variant="error" title={t("Could not switch chains.")} />
      )}
    </>
  );
};
