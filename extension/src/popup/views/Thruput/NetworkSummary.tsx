import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { loadSettings } from "@shared/api/internal";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

import { chainNetworkLabel } from "./helpers";

import "./networkSummary.scss";

/** Settings can stay open in the sidebar while the popup changes networks. */
export const NetworkSummary = () => {
  const { t } = useTranslation();
  const [summary, setSummary] = useState("");

  useEffect(() => {
    let latest = 0;
    const refresh = async () => {
      const id = ++latest;
      try {
        const isThruput = await thruputRequest(ThruputUiAction.MODE);
        const label = isThruput
          ? chainNetworkLabel(t, await thruputRequest(ThruputUiAction.STATE))
          : `${t("Stellar")} · ${(await loadSettings()).networkDetails.networkName}`;
        if (id === latest) setSummary(label);
      } catch {
        if (id === latest) setSummary("");
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      latest++;
      window.removeEventListener("focus", refresh);
    };
  }, [t]);

  return (
    <small className="NetworkSummary" title={summary}>
      {summary}
    </small>
  );
};
