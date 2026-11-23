import React from "react";

import { ActionStatus } from "@shared/api/types";
import { Loading } from "popup/components/Loading";
import { Account } from "popup/views/Account";
import { ActiveTabProvider } from "popup/views/Account/contexts/activeTabContext";
import { ThruputHomeRoute } from "popup/views/Thruput";
import { useThruputMode } from "popup/views/Thruput/useThruputMode";

/** The index route: Varial's home, or the Thruput home in Thruput mode. */
export const Home = () => {
  const { isEnabled, status } = useThruputMode();

  if (status === ActionStatus.IDLE || status === ActionStatus.PENDING) {
    return <Loading />;
  }
  return isEnabled ? (
    <ThruputHomeRoute />
  ) : (
    <ActiveTabProvider>
      <Account />
    </ActiveTabProvider>
  );
};
