import { combineReducers, configureStore } from "@reduxjs/toolkit";

import { editCustomNetwork as editCustomNetworkService } from "@shared/api/internal";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { reducer as authReducer } from "../accountServices";
import { editCustomNetwork, reducer as settingsReducer } from "../settings";

jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  editCustomNetwork: jest.fn(),
}));

describe("editCustomNetwork", () => {
  it("keeps the background's error for the network form", async () => {
    jest
      .mocked(editCustomNetworkService)
      .mockRejectedValue(
        new Error(
          "Thruput Varial supports Stellar Testnet and Futurenet. Use Varial for Mainnet.",
        ),
      );
    const store = configureStore({
      reducer: combineReducers({
        auth: authReducer,
        settings: settingsReducer,
      }),
    });
    const result = await store.dispatch(
      editCustomNetwork({
        networkDetails: TESTNET_NETWORK_DETAILS,
        networkIndex: 2,
      }) as never,
    );
    expect(editCustomNetwork.rejected.match(result)).toBe(true);
    expect(store.getState().settings.error).toBe(
      "Thruput Varial supports Stellar Testnet and Futurenet. Use Varial for Mainnet.",
    );
  });
});
