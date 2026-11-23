import {
  createAsyncThunk,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";

import { ActionStatus } from "@shared/api/types";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

interface ThruputModeState {
  isEnabled: boolean;
  status: ActionStatus;
}

const initialState: ThruputModeState = {
  isEnabled: false,
  status: ActionStatus.IDLE,
};

export const loadThruputMode = createAsyncThunk<boolean>(
  "thruput/loadMode",
  () => thruputRequest<boolean>(ThruputUiAction.MODE),
);

export const saveThruputMode = createAsyncThunk<boolean, boolean>(
  "thruput/saveMode",
  (enabled) => thruputRequest<boolean>(ThruputUiAction.SET_MODE, { enabled }),
);

const thruputSlice = createSlice({
  name: "thruput",
  initialState,
  reducers: {
    /**
     * The saved mode, read again after another wallet view changed it. This is
     * a plain action, not a thunk: Varial's account-mismatch middleware runs on
     * every pending thunk, and a background refresh must not trigger it.
     */
    thruputModeRefreshed: (state, action: PayloadAction<boolean>) => {
      state.isEnabled = action.payload;
      state.status = ActionStatus.SUCCESS;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadThruputMode.pending, (state) => {
        state.status = ActionStatus.PENDING;
      })
      .addCase(loadThruputMode.fulfilled, (state, action) => {
        state.isEnabled = action.payload;
        state.status = ActionStatus.SUCCESS;
      })
      // If the mode cannot be read, open the wallet on Stellar, as Varial does.
      .addCase(loadThruputMode.rejected, (state) => {
        state.isEnabled = false;
        state.status = ActionStatus.ERROR;
      })
      .addCase(saveThruputMode.fulfilled, (state, action) => {
        state.isEnabled = action.payload;
        state.status = ActionStatus.SUCCESS;
      });
  },
});

export const { reducer } = thruputSlice;
export const { thruputModeRefreshed } = thruputSlice.actions;

export const thruputModeSelector = (state: { thruput: ThruputModeState }) =>
  state.thruput;
