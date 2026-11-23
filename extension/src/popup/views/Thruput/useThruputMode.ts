import { useEffect } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";

import { ActionStatus } from "@shared/api/types";
import type { AppDispatch } from "popup/App";
import {
  loadThruputMode,
  thruputModeRefreshed,
  thruputModeSelector,
} from "popup/ducks/thruput";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

type ModeStore = { thruput: ReturnType<typeof thruputModeSelector> };

/**
 * Returns the Thruput mode and keeps it current. The popup, the sidebar and
 * a full-screen tab each have their own store, so each view reads the saved
 * mode again when it opens and when it gets focus.
 */
export const useThruputMode = () => {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<ModeStore>();
  const mode = useSelector(thruputModeSelector);

  useEffect(() => {
    const read = () => {
      const { status } = store.getState().thruput;
      if (status === ActionStatus.IDLE) dispatch(loadThruputMode());
      else if (status !== ActionStatus.PENDING)
        // The last known mode stays if the read fails.
        thruputRequest<boolean>(ThruputUiAction.MODE)
          .then((isEnabled) => dispatch(thruputModeRefreshed(isEnabled)))
          .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    read();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [dispatch, store]);

  return mode;
};
