import { ActionStatus } from "@shared/api/types";
import { THRUPUT_NETWORKS, ThruputNetwork } from "thruput/networks";
import type { ThruputState } from "thruput/types";

import { loadThruputBalances, loadThruputWallet, reducer } from "../thruput";

const initial = () => reducer(undefined, { type: "init" });
const hog = (balance: string) => [
  { address: "native", symbol: "HOG", decimals: 7, balance },
];
const wallet = (selectedAccount: string): ThruputState => ({
  accounts: [],
  network: ThruputNetwork.FUTURENET,
  networkHash: "hash",
  sites: [],
  outgoing: [],
  customNetworks: [],
  futurenetHash: THRUPUT_NETWORKS.futurenet.networkHash,
  locked: false,
  selectedAccount,
});

describe("thruput slice", () => {
  it("ignores balances that arrive after a newer request", () => {
    let state = initial();
    state = reducer(state, loadThruputBalances.pending("a", "account-a"));
    state = reducer(state, loadThruputBalances.pending("b", "account-b"));
    state = reducer(
      state,
      loadThruputBalances.fulfilled(hog("2"), "b", "account-b"),
    );
    state = reducer(
      state,
      loadThruputBalances.fulfilled(hog("1"), "a", "account-a"),
    );
    state = reducer(
      state,
      loadThruputBalances.rejected(null, "a", "account-a", {
        code: 4100,
        message: "Wallet session changed",
      }),
    );
    expect(state.balances).toEqual(hog("2"));
    expect(state.balancesStatus).toBe(ActionStatus.SUCCESS);
  });

  it("ignores a wallet state that arrives after a newer request", () => {
    let state = initial();
    state = reducer(state, loadThruputWallet.pending("old"));
    state = reducer(state, loadThruputWallet.pending("new"));
    state = reducer(state, loadThruputWallet.fulfilled(wallet("b"), "new"));
    state = reducer(state, loadThruputWallet.fulfilled(wallet("a"), "old"));
    expect(state.wallet?.selectedAccount).toBe("b");
  });

  it("keeps a loaded wallet when a refresh fails", () => {
    let state = initial();
    state = reducer(state, loadThruputWallet.pending("1"));
    state = reducer(state, loadThruputWallet.fulfilled(wallet("a"), "1"));
    state = reducer(state, loadThruputWallet.pending("2"));
    state = reducer(state, loadThruputWallet.rejected(new Error("x"), "2"));
    expect(state.walletStatus).toBe(ActionStatus.SUCCESS);
    expect(state.wallet?.selectedAccount).toBe("a");
  });

  it("reports an error when the first wallet load fails", () => {
    let state = initial();
    state = reducer(state, loadThruputWallet.pending("1"));
    state = reducer(state, loadThruputWallet.rejected(new Error("x"), "1"));
    expect(state.walletStatus).toBe(ActionStatus.ERROR);
  });
});
