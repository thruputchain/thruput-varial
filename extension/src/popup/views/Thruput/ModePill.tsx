import React from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Icon } from "@stellar/design-system";

import { AppDispatch } from "popup/App";
import { ROUTES } from "popup/constants/routes";
import { saveThruputMode } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";

import "./modeSetting.scss";

/** Shows that Thruput mode is on. Selecting it returns to Stellar. */
export const ThruputModePill = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();

  const switchToStellar = async () => {
    await dispatch(saveThruputMode(false)).unwrap();
    navigateTo(ROUTES.account, navigate);
  };

  return (
    <button
      type="button"
      className="ThruputModePill"
      title={t("Switch to Stellar")}
      aria-label={t("Switch to Stellar")}
      data-testid="thruput-mode-pill"
      onClick={switchToStellar}
    >
      {t("Thruput")}
      <Icon.SwitchHorizontal01 aria-hidden="true" />
    </button>
  );
};
