import React from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Icon, Toggle } from "@stellar/design-system";

import { AppDispatch } from "popup/App";
import { saveThruputMode } from "popup/ducks/thruput";

import { useThruputMode } from "./useThruputMode";

import "./modeSetting.scss";

/** A row in Settings → General that turns Thruput mode on and off. */
export const ThruputModeSetting = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const { isEnabled } = useThruputMode();

  return (
    <div className="Settings__row ThruputModeSetting">
      <div className="Settings__icon">
        <Icon.Globe01 />
      </div>
      <label className="ThruputModeSetting__label" htmlFor="thruput-mode">
        {t("Thruput mode")}
      </label>
      <Toggle
        id="thruput-mode"
        fieldSize="sm"
        checked={isEnabled}
        onChange={() => {
          dispatch(saveThruputMode(!isEnabled));
        }}
      />
    </div>
  );
};
