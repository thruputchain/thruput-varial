import { useCallback, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import { loadAccount, loadSettings } from "@shared/api/internal";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import type { AppDispatch } from "popup/App";
import { saveAccount, saveApplicationState } from "popup/ducks/accountServices";
import { saveSettingsAction } from "popup/ducks/settings";
import {
  loadThruputWallet,
  thruputAccountSelector,
  thruputModeSelector,
} from "popup/ducks/thruput";

/**
 * Loads the Thruput wallet state when a Thruput screen opens and when the
 * window gets focus again. The background service holds the state.
 */
export const useThruputWallet = () => {
  const dispatch = useDispatch<AppDispatch>();
  const { wallet, walletStatus } = useSelector(thruputModeSelector);
  const account = useSelector(thruputAccountSelector);
  const [applicationState, setApplicationState] = useState<APPLICATION_STATE>();
  const [hasBootstrapError, setHasBootstrapError] = useState(false);
  // True after a wallet load that started on this screen. A wallet in Redux
  // from before can be stale, for example still locked after an unlock.
  const [isFresh, setIsFresh] = useState(false);

  const refresh = useCallback(() => dispatch(loadThruputWallet()), [dispatch]);

  useEffect(() => {
    let isMounted = true;
    void refresh().finally(() => {
      if (isMounted) setIsFresh(true);
    });
    // The shared session timer and lock listener read these from Redux.
    Promise.all([loadAccount(), loadSettings()])
      .then(([accountData, settings]) => {
        if (!isMounted || !accountData) return;
        dispatch(saveAccount(accountData));
        dispatch(saveSettingsAction(settings));
        const state =
          accountData.applicationState || APPLICATION_STATE.APPLICATION_STARTED;
        dispatch(saveApplicationState(state));
        setApplicationState(state);
      })
      .catch(() => {
        if (isMounted) setHasBootstrapError(true);
      });

    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      isMounted = false;
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [dispatch, refresh]);

  return {
    wallet,
    walletStatus,
    isFresh,
    account,
    applicationState,
    hasBootstrapError,
    refresh,
  };
};
