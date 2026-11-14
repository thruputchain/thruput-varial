import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";

import { ActionStatus } from "@shared/api/types";
import { AppDispatch } from "popup/App";
import { Loading } from "popup/components/Loading";
import { loadThruputMode, thruputModeSelector } from "popup/ducks/thruput";
import { Account } from "popup/views/Account";
import { ActiveTabProvider } from "popup/views/Account/contexts/activeTabContext";
import { ThruputHomeRoute } from "popup/views/Thruput";

/** The index route: Varial's home, or the Thruput home in Thruput mode. */
export const Home = () => {
  const dispatch = useDispatch<AppDispatch>();
  const { isEnabled, status } = useSelector(thruputModeSelector);

  useEffect(() => {
    if (status === ActionStatus.IDLE) dispatch(loadThruputMode());
  }, [dispatch, status]);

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
