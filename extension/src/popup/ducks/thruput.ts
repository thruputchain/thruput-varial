import {
  createAsyncThunk,
  createSelector,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";

import { ActionStatus } from "@shared/api/types";
import { thruputRequest, ThruputRequestError } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import {
  ThruputUiAction,
  type ThruputBalance,
  type ThruputState,
} from "thruput/types";

interface ThruputSliceState {
  /** Thruput mode. Off: the wallet opens on Stellar. */
  isEnabled: boolean;
  status: ActionStatus;
  wallet: ThruputState | null;
  walletStatus: ActionStatus;
  /** Balances of the selected account on the current network. */
  balances: ThruputBalance[] | null;
  balancesStatus: ActionStatus;
  balancesError: unknown;
  /** The latest request of each kind. Older responses are ignored. */
  walletRequestId: string | null;
  balancesRequestId: string | null;
}

const initialState: ThruputSliceState = {
  isEnabled: false,
  status: ActionStatus.IDLE,
  wallet: null,
  walletStatus: ActionStatus.IDLE,
  balances: null,
  balancesStatus: ActionStatus.IDLE,
  balancesError: null,
  walletRequestId: null,
  balancesRequestId: null,
};

export const loadThruputMode = createAsyncThunk<boolean>(
  "thruput/loadMode",
  () => thruputRequest(ThruputUiAction.MODE),
);

export const saveThruputMode = createAsyncThunk<boolean, boolean>(
  "thruput/saveMode",
  (enabled) => thruputRequest(ThruputUiAction.SET_MODE, { enabled }),
);

export const loadThruputWallet = createAsyncThunk<ThruputState>(
  "thruput/loadWallet",
  () => thruputRequest(ThruputUiAction.STATE),
);

export const loadThruputBalances = createAsyncThunk<
  ThruputBalance[],
  string,
  { rejectValue: unknown }
>("thruput/loadBalances", async (account, { rejectWithValue }) => {
  try {
    return await thruputRequest(ThruputUiAction.PORTFOLIO, {
      account,
    });
  } catch (error) {
    // Keep Redux state serializable: store the code and message only.
    return rejectWithValue(
      error instanceof ThruputRequestError
        ? { code: error.code, message: error.message }
        : { code: -32603, message: "Wallet request failed" },
    );
  }
});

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
      })
      .addCase(loadThruputWallet.pending, (state, action) => {
        state.walletRequestId = action.meta.requestId;
        // Keep showing the last state while it refreshes.
        if (!state.wallet) state.walletStatus = ActionStatus.PENDING;
      })
      .addCase(loadThruputWallet.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.walletRequestId) return;
        const changed =
          state.wallet?.networkHash !== action.payload.networkHash ||
          state.wallet?.selectedAccount !== action.payload.selectedAccount;
        state.wallet = action.payload;
        state.walletStatus = ActionStatus.SUCCESS;
        if (changed) {
          state.balances = null;
          state.balancesStatus = ActionStatus.IDLE;
        }
      })
      // A failed refresh keeps the wallet that is already loaded.
      .addCase(loadThruputWallet.rejected, (state, action) => {
        if (action.meta.requestId !== state.walletRequestId) return;
        if (!state.wallet) state.walletStatus = ActionStatus.ERROR;
      })
      .addCase(loadThruputBalances.pending, (state, action) => {
        state.balancesRequestId = action.meta.requestId;
        state.balancesStatus = ActionStatus.PENDING;
        state.balancesError = null;
      })
      // Ignore a response for an older request, for example for the account
      // that was selected before.
      .addCase(loadThruputBalances.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.balancesRequestId) return;
        state.balances = action.payload;
        state.balancesStatus = ActionStatus.SUCCESS;
      })
      .addCase(loadThruputBalances.rejected, (state, action) => {
        if (action.meta.requestId !== state.balancesRequestId) return;
        state.balancesStatus = ActionStatus.ERROR;
        state.balancesError = action.payload ?? action.error;
      });
  },
});

export const { reducer } = thruputSlice;
export const { thruputModeRefreshed } = thruputSlice.actions;

type State = { thruput: ThruputSliceState };

export const thruputModeSelector = (state: State) => state.thruput;

export const thruputWalletSelector = (state: State) => state.thruput.wallet;

/** The account that the user selected for this network, or the first one. */
export const thruputAccountSelector = (
  state: State,
): ThruputAccount | undefined => {
  const wallet = state.thruput.wallet;
  return (
    wallet?.accounts.find(
      (account) => account.address === wallet.selectedAccount,
    ) ?? wallet?.accounts[0]
  );
};

// Memoized: a new object on every call would re-render each subscriber.
export const thruputBalancesSelector = createSelector(
  [
    (state: State) => state.thruput.balances,
    (state: State) => state.thruput.balancesStatus,
    (state: State) => state.thruput.balancesError,
  ],
  (balances, status, error) => ({ balances, status, error }),
);
