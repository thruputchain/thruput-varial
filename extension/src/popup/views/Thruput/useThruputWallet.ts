import { useCallback, useEffect, useRef, useState } from "react";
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

  const isMounted = useRef(false);

  const refresh = useCallback(() => dispatch(loadThruputWallet()), [dispatch]);

  // The shared session timer and lock listener read these from Redux.
  const loadAppState = useCallback(async () => {
    try {
      const [accountData, settings] = await Promise.all([
        loadAccount(),
        loadSettings(),
      ]);
      if (!isMounted.current || !accountData) return;
      dispatch(saveAccount(accountData));
      dispatch(saveSettingsAction(settings));
      const state =
        accountData.applicationState || APPLICATION_STATE.APPLICATION_STARTED;
      dispatch(saveApplicationState(state));
      setApplicationState(state);
      setHasBootstrapError(false);
    } catch {
      if (isMounted.current) setHasBootstrapError(true);
    }
  }, [dispatch]);

  /** Loads everything again, for example after an error. */
  const retry = useCallback(() => {
    void loadAppState();
    void refresh();
  }, [loadAppState, refresh]);

  useEffect(() => {
    isMounted.current = true;
    void refresh().finally(() => {
      if (isMounted.current) setIsFresh(true);
    });
    void loadAppState();

    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      isMounted.current = false;
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadAppState, refresh]);

  return {
    wallet,
    walletStatus,
    isFresh,
    account,
    applicationState,
    hasBootstrapError,
    retry,
  };
};
