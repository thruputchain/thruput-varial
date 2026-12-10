import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Icon } from "@stellar/design-system";

import { AppDispatch } from "popup/App";
import { ROUTES } from "popup/constants/routes";
import { saveThruputMode, thruputModeSelector } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";

import "./modePill.scss";

/**
 * The Thruput mode switch in the home header. It is grey in Stellar mode and
 * colored in Thruput mode. Selecting it changes the mode.
 */
export const ThruputModePill = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { isEnabled } = useSelector(thruputModeSelector);
  const [isSaving, setIsSaving] = useState(false);

  const label = isEnabled ? t("Switch to Stellar") : t("Switch to Thruput");

  const switchMode = async () => {
    setIsSaving(true);
    try {
      await dispatch(saveThruputMode(!isEnabled)).unwrap();
      navigateTo(ROUTES.account, navigate);
    } catch {
      // The mode did not change, and the pill still shows the old mode.
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <button
      type="button"
      className={`ThruputModePill${isEnabled ? " ThruputModePill--on" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={isEnabled}
      data-testid="thruput-mode-pill"
      disabled={isSaving}
      onClick={switchMode}
    >
      {t("Thruput")}
      <Icon.SwitchHorizontal01 aria-hidden="true" />
    </button>
  );
};
