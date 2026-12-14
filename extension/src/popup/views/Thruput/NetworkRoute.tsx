import React from "react";
import { Route, Routes } from "react-router-dom";

import { ActionStatus } from "@shared/api/types";
import { Loading } from "popup/components/Loading";
import { ROUTES } from "popup/constants/routes";
import { getPathFromRoute } from "popup/helpers/route";
import { ManageNetwork } from "popup/views/ManageNetwork";

import { ThruputGate } from "./Gate";
import { ThruputNetworkSettings } from "./Network";
import { ThruputNetworkForm } from "./NetworkForm";
import { useThruputMode } from "./useThruputMode";

import "./styles.scss";

const path = (fullRoute: ROUTES) =>
  getPathFromRoute({ fullRoute, basePath: "/manage-network/" });

/**
 * Settings → Network: Varial's Stellar network pages, or in Thruput mode the
 * same pages for the Thruput networks.
 */
export const NetworkRoute = () => {
  const { isEnabled, status } = useThruputMode();

  if (status === ActionStatus.IDLE || status === ActionStatus.PENDING) {
    return <Loading />;
  }
  return isEnabled ? (
    <ThruputGate>
      {({ wallet }) => (
        <Routes>
          <Route
            path={path(ROUTES.networkSettings)}
            element={<ThruputNetworkSettings wallet={wallet} />}
          />
          <Route
            path={path(ROUTES.addNetwork)}
            element={<ThruputNetworkForm wallet={wallet} isEditing={false} />}
          />
          <Route
            path={path(ROUTES.editNetwork)}
            element={<ThruputNetworkForm wallet={wallet} isEditing />}
          />
        </Routes>
      )}
    </ThruputGate>
  ) : (
    <ManageNetwork />
  );
};
