import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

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

/**
 * Reads the mode again without a loading state, for example after another
 * wallet view changed it.
 */
export const refreshThruputMode = createAsyncThunk<boolean>(
  "thruput/refreshMode",
  () => thruputRequest<boolean>(ThruputUiAction.MODE),
);

export const saveThruputMode = createAsyncThunk<boolean, boolean>(
  "thruput/saveMode",
  (enabled) => thruputRequest<boolean>(ThruputUiAction.SET_MODE, { enabled }),
);

const thruputSlice = createSlice({
  name: "thruput",
  initialState,
  reducers: {},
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
      .addCase(refreshThruputMode.fulfilled, (state, action) => {
        state.isEnabled = action.payload;
        state.status = ActionStatus.SUCCESS;
      })
      .addCase(saveThruputMode.fulfilled, (state, action) => {
        state.isEnabled = action.payload;
        state.status = ActionStatus.SUCCESS;
      });
  },
});

export const { reducer } = thruputSlice;

export const thruputModeSelector = (state: { thruput: ThruputModeState }) =>
  state.thruput;
