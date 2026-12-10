import React from "react";

import { ActionStatus } from "@shared/api/types";
import { Loading } from "popup/components/Loading";
import { ManageNetwork } from "popup/views/ManageNetwork";

import { ThruputGate } from "./Gate";
import { ThruputNetworkSettings } from "./Network";
import { useThruputMode } from "./useThruputMode";

import "./styles.scss";

/**
 * Settings → Network: Varial's Stellar network pages, or the Thruput networks
 * in Thruput mode.
 */
export const NetworkRoute = () => {
  const { isEnabled, status } = useThruputMode();

  if (status === ActionStatus.IDLE || status === ActionStatus.PENDING) {
    return <Loading />;
  }
  return isEnabled ? (
    <ThruputGate>
      {({ wallet }) => <ThruputNetworkSettings wallet={wallet} />}
    </ThruputGate>
  ) : (
    <ManageNetwork />
  );
};
