import React from "react";
import {
  addressFromBase58,
  addressToStrkey,
  toBase58,
} from "@thruputchain/client";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore, type Middleware } from "@reduxjs/toolkit";

import browser from "webextension-polyfill";

import * as ApiInternal from "@shared/api/internal";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { reducer as auth } from "popup/ducks/accountServices";
import { reducer as settings } from "popup/ducks/settings";
import { loadThruputWallet, reducer as thruput } from "popup/ducks/thruput";
import { reducer as transactionSubmission } from "popup/ducks/transactionSubmission";
import { View } from "popup/basics/layout/View";
import { ROUTES } from "popup/constants/routes";
import { thruputRequest, ThruputRequestError } from "popup/helpers/thruput";
import { Home } from "popup/views/Home";
import { Thruput } from "popup/views/Thruput";
import { displayAddress, shortAddress } from "popup/views/Thruput/helpers";
import { NetworkRoute } from "popup/views/Thruput/NetworkRoute";
import { numberedGrants } from "popup/views/Thruput/TransactionReview";
import { HOG_TOKEN, THRUPUT_NETWORKS, ThruputNetwork } from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

jest.mock("popup/helpers/thruput", () => ({
  ...jest.requireActual("popup/helpers/thruput"),
  thruputRequest: jest.fn(),
}));
jest.mock("webextension-polyfill", () => ({
  permissions: { request: jest.fn(async () => true) },
  tabs: { create: jest.fn() },
}));
jest.mock("popup/views/Account", () => ({
  Account: () => <div>Stellar home</div>,
}));
jest.mock("popup/views/ManageNetwork", () => ({
  ManageNetwork: () => <div>Stellar networks</div>,
}));
jest.mock("popup/components/identicons/IdenticonImg", () => ({
  IdenticonImg: () => null,
}));
jest.mock("popup/basics/shadcn/Toast", () => ({
  showToast: jest.fn(),
}));

const bytes = (value: number) => new Uint8Array(32).fill(value);
const account = {
  address: toBase58(bytes(0x12)),
  publicKey: toBase58(bytes(0x34)),
  stellarPublicKey: "GTEST",
  name: "Account 1",
  nonce: "0",
};
const importedAccount = {
  address: toBase58(bytes(0x13)),
  publicKey: toBase58(bytes(0x35)),
  stellarPublicKey: "GIMPORTED",
  name: "Imported 1",
  nonce: "0",
};
// Varial's Stellar wallets for the same keys.
const stellarAccounts = [
  { publicKey: "GTEST", name: "Account 1", imported: false },
  { publicKey: "GIMPORTED", name: "Imported 1", imported: true },
];
const recipient = toBase58(bytes(0x56));
const userToken = {
  address: toBase58(bytes(0x66)),
  symbol: "MINE",
  decimals: 6,
};
const wallet: ThruputState = {
  accounts: [account],
  network: ThruputNetwork.FUTURENET,
  networkHash: THRUPUT_NETWORKS.futurenet.networkHash,
  sites: [],
  outgoing: [],
  locked: false,
  customNetworks: [],
  futurenetHash: THRUPUT_NETWORKS.futurenet.networkHash,
};

let thruputMode: boolean;
let walletState: ThruputState;
let portfolio: () => Promise<unknown>;
const request = jest.mocked(thruputRequest);
const probedHash = toBase58(bytes(0x77));
const resetFuturenetHash = toBase58(bytes(0x78));

const createStore = () =>
  configureStore({
    reducer: { auth, settings, thruput, transactionSubmission },
  });

/** Opens `path`. An array is a history: its last entry opens. */
const mount = (path: string | string[] = "/", store = createStore()) =>
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={Array.isArray(path) ? path : [path]}>
        <View>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path={`${ROUTES.thruput}/*`} element={<Thruput />} />
            <Route path={ROUTES.welcome} element={<div>Onboarding</div>} />
            <Route
              path={ROUTES.unlockAccount}
              element={<div>Unlock wallet</div>}
            />
            <Route path={ROUTES.addAccount} element={<div>Add account</div>} />
            <Route
              path={ROUTES.settings}
              element={<div>Varial settings</div>}
            />
            <Route
              path={`${ROUTES.manageNetwork}/*`}
              element={<NetworkRoute />}
            />
          </Routes>
        </View>
      </MemoryRouter>
    </Provider>,
  );

const portfolioCalls = () =>
  request.mock.calls.filter(([action]) => action === ThruputUiAction.PORTFOLIO);

beforeEach(() => {
  jest.clearAllMocks();
  thruputMode = true;
  walletState = wallet;
  portfolio = async () => [
    { ...HOG_TOKEN, balance: "125000000" },
    { ...userToken, balance: "0", manual: true },
  ];
  jest.spyOn(ApiInternal, "loadAccount").mockResolvedValue({
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    publicKey: account.stellarPublicKey,
    allAccounts: stellarAccounts,
  } as Awaited<ReturnType<typeof ApiInternal.loadAccount>>);
  jest
    .spyOn(ApiInternal, "loadSettings")
    .mockResolvedValue(
      {} as Awaited<ReturnType<typeof ApiInternal.loadSettings>>,
    );
  request.mockImplementation(async (action, input) => {
    switch (action) {
      case ThruputUiAction.MODE:
        return thruputMode;
      case ThruputUiAction.SET_MODE:
        thruputMode = (input as { enabled?: boolean })?.enabled === true;
        return thruputMode;
      case ThruputUiAction.STATE:
        return walletState;
      case ThruputUiAction.PORTFOLIO:
        return portfolio();
      case ThruputUiAction.PROBE_NETWORK:
        return { rpcUrl: "http://127.0.0.1:9545", networkHash: probedHash };
      default:
        return null;
    }
  });
});

describe("Thruput mode", () => {
  it("opens Varial's Stellar home when Thruput mode is off", async () => {
    thruputMode = false;
    mount();
    expect(await screen.findByText("Stellar home")).toBeInTheDocument();
    expect(portfolioCalls()).toHaveLength(0);
  });

  it("shows the mode that another wallet view saved when it gets focus", async () => {
    thruputMode = false;
    mount();
    expect(await screen.findByText("Stellar home")).toBeInTheDocument();
    thruputMode = true;
    fireEvent.focus(window);
    expect(await screen.findByTestId("thruput-home")).toBeInTheDocument();
  });

  it("refreshes the mode on focus without a pending thunk", async () => {
    // Varial's account-mismatch middleware runs on every pending thunk.
    const actions: { type: string; meta?: { requestStatus?: string } }[] = [];
    const record: Middleware = () => (next) => (action) => {
      actions.push(action as (typeof actions)[number]);
      return next(action);
    };
    const store = configureStore({
      reducer: { auth, settings, thruput, transactionSubmission },
      middleware: (getDefault) => getDefault().concat(record),
    });
    mount("/", store);
    expect(await screen.findByTestId("thruput-home")).toBeInTheDocument();
    actions.length = 0;
    fireEvent.focus(window);
    await waitFor(() =>
      expect(actions.map(({ type }) => type)).toContain(
        "thruput/thruputModeRefreshed",
      ),
    );
    // Only the mode refresh also runs in Stellar mode.
    expect(
      actions.filter(
        ({ type, meta }) =>
          type.startsWith("thruput/") &&
          type.includes("Mode") &&
          meta?.requestStatus === "pending",
      ),
    ).toEqual([]);
  });

  it("can return to Stellar without a software account", async () => {
    walletState = { ...wallet, accounts: [] };
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Switch to Stellar" }),
    );
    expect(await screen.findByText("Stellar home")).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(ThruputUiAction.SET_MODE, {
      enabled: false,
    });
  });
});

describe("Network chain selector", () => {
  it("switches chains in place without changing the saved network", async () => {
    mount(ROUTES.networkSettings);
    const active = await screen.findByRole("button", {
      name: "Thruput",
      pressed: true,
    });
    fireEvent.click(active);
    expect(request).not.toHaveBeenCalledWith(
      ThruputUiAction.SET_MODE,
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Stellar" }));
    expect(await screen.findByText("Stellar networks")).toBeInTheDocument();
    expect(request).not.toHaveBeenCalledWith(
      ThruputUiAction.NETWORK,
      expect.anything(),
    );
  });

  it("offers a way back to Stellar if the Thruput wallet fails to load", async () => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.STATE) throw new Error("unavailable");
      return base(action, input);
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Switch to Stellar" }),
    );
    expect(await screen.findByText("Stellar home")).toBeInTheDocument();
  });

  it("keeps the mode when the wallet cannot save it", async () => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.SET_MODE) throw new Error("no storage");
      return base(action, input);
    });
    mount(ROUTES.networkSettings);
    fireEvent.click(await screen.findByRole("button", { name: "Stellar" }));
    expect(await screen.findByText("Could not switch chains.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Thruput", pressed: true }),
    ).toBeEnabled();
  });
});

describe("Varial screens in Thruput mode", () => {
  it("opens Home for the removed Thruput settings path", async () => {
    mount("/thruput/settings");
    expect(await screen.findByTestId("thruput-home")).toBeInTheDocument();
  });

  it("opens Varial's Settings from the Wallets sheet", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("account-chip"));
    fireEvent.click(await screen.findByTestId("account-sheet-settings"));
    expect(await screen.findByText("Varial settings")).toBeInTheDocument();
  });

  it("offers the Thruput ways to add a wallet", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("account-chip"));
    fireEvent.click(await screen.findByTestId("thruput-add-wallet"));
    expect(
      screen.getByText("Create a new wallet").closest("a"),
    ).toHaveAttribute("href", ROUTES.addAccount);
    fireEvent.click(screen.getByText("Import a Thruput prototype account"));
    expect(
      await screen.findByLabelText("Prototype recovery phrase"),
    ).toBeInTheDocument();
  });

  it("lists the accounts in Varial's Wallets sheet, and selects one", async () => {
    walletState = { ...wallet, accounts: [account, importedAccount] };
    mount();
    fireEvent.click(await screen.findByTestId("account-chip"));

    expect(
      await screen.findByTestId("thruput-wallets-header-address"),
    ).toHaveTextContent(shortAddress(account.address));
    const rows = screen.getAllByTestId("thruput-wallet-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute("aria-current", "true");
    expect(rows[0]).not.toHaveTextContent("Imported");
    expect(rows[1]).toHaveTextContent(
      `Imported 1${shortAddress(importedAccount.address)}•Imported`,
    );

    expect(rows[1]).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(rows[1], { key: "Enter" });
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.SELECT_ACCOUNT, {
        account: importedAccount.address,
      }),
    );
  });

  it("copies the Z address from the Wallets sheet", async () => {
    const writeText = jest.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mount();
    fireEvent.click(await screen.findByTestId("account-chip"));
    fireEvent.click(await screen.findByTestId("wallets-header-copy"));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(displayAddress(account.address)),
    );
  });

  it("renames the wallet with Varial's rename form", async () => {
    const rename = jest
      .spyOn(ApiInternal, "updateAccountName")
      .mockResolvedValue({ allAccounts: stellarAccounts } as Awaited<
        ReturnType<typeof ApiInternal.updateAccountName>
      >);
    mount();
    fireEvent.click(await screen.findByTestId("account-chip"));
    fireEvent.click(await screen.findByTestId("wallets-header-edit-name"));
    const input = await screen.findByTestId("rename-wallet-input");
    fireEvent.change(input, { target: { value: "Savings" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() =>
      expect(rename).toHaveBeenCalledWith(
        expect.objectContaining({
          accountName: "Savings",
          publicKey: account.stellarPublicKey,
        }),
      ),
    );
  });

  it("imports a prototype account, then opens Home on it", async () => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.IMPORT) {
        walletState = { ...wallet, accounts: [account, importedAccount] };
        return { publicKey: importedAccount.stellarPublicKey };
      }
      return base(action, input);
    });
    mount(ROUTES.thruputImport);

    const importButton = await screen.findByTestId("thruput-import-button");
    fireEvent.input(screen.getByLabelText("Prototype recovery phrase"), {
      target: { value: "one two three" },
    });
    fireEvent.input(screen.getByLabelText("Wallet password"), {
      target: { value: "My-password123" },
    });
    expect(importButton).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText(
        "I’m aware Varial can’t recover the imported account",
      ),
    );
    await waitFor(() => expect(importButton).toBeEnabled());
    fireEvent.click(importButton);

    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.SELECT_ACCOUNT, {
        account: importedAccount.address,
      }),
    );
    expect(request).toHaveBeenCalledWith(ThruputUiAction.IMPORT, {
      kind: "thruput-prototype-v1",
      password: "My-password123",
      mnemonic: "one two three",
      index: 0,
    });
    expect(await screen.findByTestId("thruput-home")).toBeInTheDocument();
  });

  it("checks the fields of the new format after the user changes it", async () => {
    mount(ROUTES.thruputImport);
    const importButton = await screen.findByTestId("thruput-import-button");
    fireEvent.input(screen.getByLabelText("Prototype recovery phrase"), {
      target: { value: "00".repeat(32) },
    });
    fireEvent.input(screen.getByLabelText("Wallet password"), {
      target: { value: "My-password123" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "I’m aware Varial can’t recover the imported account",
      ),
    );
    // The account index is not part of the seed format.
    fireEvent.input(
      screen.getByLabelText("Prototype account index (starts at zero)"),
      { target: { value: "" } },
    );
    expect(importButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Recovery format"), {
      target: { value: "thruput-seed-v1" },
    });
    await waitFor(() => expect(importButton).toBeEnabled());
  });

  it("opens Home after an import, also when the reload after it fails", async () => {
    const base = request.getMockImplementation()!;
    let isImported = false;
    let isReloadFailing = false;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.IMPORT) {
        isImported = true;
        isReloadFailing = true;
        walletState = { ...wallet, accounts: [account, importedAccount] };
        return { publicKey: importedAccount.stellarPublicKey };
      }
      if (action === ThruputUiAction.STATE && isImported && isReloadFailing) {
        isReloadFailing = false;
        throw new ThruputRequestError(-32603, "Wallet request failed");
      }
      return base(action, input);
    });
    mount(ROUTES.thruputImport);
    const importButton = await screen.findByTestId("thruput-import-button");
    fireEvent.input(screen.getByLabelText("Prototype recovery phrase"), {
      target: { value: "one two three" },
    });
    fireEvent.input(screen.getByLabelText("Wallet password"), {
      target: { value: "My-password123" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "I’m aware Varial can’t recover the imported account",
      ),
    );
    await waitFor(() => expect(importButton).toBeEnabled());
    fireEvent.click(importButton);
    expect(await screen.findByTestId("thruput-home")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Import failed. Check the recovery material, account index, and wallet password.",
      ),
    ).toBeNull();
  });

  it("lists and disconnects the Thruput connected apps", async () => {
    walletState = {
      ...wallet,
      sites: ["https://app.example.com", "http://localhost:3000"],
    };
    mount();
    fireEvent.click(await screen.findByTitle("Connected apps"));
    expect(await screen.findByText("app.example.com")).toBeInTheDocument();
    expect(screen.getByText("localhost:3000")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("thruput-disconnect-all"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.REVOKE, {
        origin: "http://localhost:3000",
      }),
    );
    expect(request).toHaveBeenCalledWith(ThruputUiAction.REVOKE, {
      origin: "https://app.example.com",
    });
  });

  it("shows an empty connected apps sheet with a link to Discover", async () => {
    mount();
    fireEvent.click(await screen.findByTitle("Connected apps"));
    expect(
      await screen.findByTestId("thruput-connected-apps-empty"),
    ).toBeInTheDocument();
  });

  it("shows Varial's network pages in Stellar mode", async () => {
    thruputMode = false;
    mount(ROUTES.networkSettings);
    expect(await screen.findByText("Stellar networks")).toBeInTheDocument();
  });
});

describe("Thruput home", () => {
  it("shows the native balance and every token the user added, also at zero", async () => {
    mount();
    await waitFor(() =>
      expect(
        screen.getByTestId("account-view-total-balance"),
      ).toHaveTextContent("12.5"),
    );
    expect(screen.getByText("Native tokens")).toBeInTheDocument();
    // The native token is never shown by its symbol.
    expect(document.body).not.toHaveTextContent(/\bHOG\b/);
    expect(screen.getByText(userToken.symbol)).toBeInTheDocument();
    expect(screen.getAllByTestId("thruput-token-row")).toHaveLength(2);
  });

  it("shows the Tokens tab, and Collectibles as not available yet", async () => {
    mount();
    expect(await screen.findByTestId("thruput-tab-tokens")).toHaveTextContent(
      "Tokens",
    );
    const collectibles = screen.getByTestId("thruput-tab-collectibles");
    expect(collectibles).toHaveAttribute("aria-disabled", "true");
    expect(collectibles).toHaveAttribute("title", "Soon");
  });

  it("offers funding instead of the token list when the account has no HOG", async () => {
    let funded = false;
    portfolio = async () => [
      { ...HOG_TOKEN, balance: funded ? "10000000" : "0" },
    ];
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.AIRDROP) {
        funded = true;
        return { hash: "hash" };
      }
      return respond(action, input);
    });
    mount();
    expect(await screen.findByTestId("thruput-swap")).toBeDisabled();
    expect(screen.queryByTestId("thruput-tokens")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("thruput-fund"));
    await waitFor(() =>
      expect(
        screen.queryByTestId("thruput-not-funded"),
      ).not.toBeInTheDocument(),
    );
    expect(request).toHaveBeenCalledWith(ThruputUiAction.AIRDROP, {
      account: account.address,
    });
    expect(screen.getByTestId("thruput-tokens")).toBeInTheDocument();
  });

  it("funds from the node's faucet in Discover on other networks", async () => {
    walletState = { ...wallet, network: ThruputNetwork.LOCALNET };
    mount(`${ROUTES.thruput}/discover`);
    fireEvent.click(await screen.findByTestId("thruput-discover-faucet"));
    expect(
      await screen.findByText("Test funding confirmed."),
    ).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(ThruputUiAction.AIRDROP, {
      account: account.address,
    });
  });

  it("lists the faucet first in Discover, and opens an app in a tab", async () => {
    mount(`${ROUTES.thruput}/discover`);
    const apps = await screen.findAllByTestId("thruput-discover-row");
    expect(apps[0]).toHaveTextContent("Faucet");
    expect(screen.getByText("Create and launch tokens.")).toBeInTheDocument();
    expect(
      screen.queryByText("Example apps are available on Thruput Futurenet."),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("thruput-discover-swap"));
    expect(jest.mocked(browser.tabs.create)).toHaveBeenCalledWith({
      url: "https://examples.thruput.network/swap/",
    });
  });

  it("routes a fresh installation to onboarding before it requests balances", async () => {
    jest.spyOn(ApiInternal, "loadAccount").mockResolvedValue({
      applicationState: APPLICATION_STATE.APPLICATION_STARTED,
    } as Awaited<ReturnType<typeof ApiInternal.loadAccount>>);
    mount();
    expect(await screen.findByText("Onboarding")).toBeInTheDocument();
    expect(portfolioCalls()).toHaveLength(0);
  });

  it("routes a locked wallet to unlock before it requests balances", async () => {
    walletState = { ...wallet, locked: true };
    mount();
    expect(await screen.findByText("Unlock wallet")).toBeInTheDocument();
    expect(portfolioCalls()).toHaveLength(0);
  });

  it("does not act on a locked state from before the screen opened", async () => {
    const store = createStore();
    store.dispatch(loadThruputWallet.pending("before"));
    store.dispatch(
      loadThruputWallet.fulfilled({ ...wallet, locked: true }, "before"),
    );
    // The account loads before the wallet state, as after an unlock.
    let releaseState = () => {};
    const stateLoaded = new Promise<void>((resolve) => {
      releaseState = resolve;
    });
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.STATE) await stateLoaded;
      return respond(action, input);
    });
    mount("/", store);
    await waitFor(() =>
      expect(store.getState().auth.applicationState).toBe(
        APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      ),
    );
    expect(screen.queryByText("Unlock wallet")).not.toBeInTheDocument();
    releaseState();
    await waitFor(() =>
      expect(
        screen.getByTestId("account-view-total-balance"),
      ).toHaveTextContent("12.5"),
    );
    expect(screen.queryByText("Unlock wallet")).not.toBeInTheDocument();
  });

  it("reloads balances when the wallet gets focus", async () => {
    mount();
    await waitFor(() => expect(portfolioCalls()).toHaveLength(1));
    portfolio = async () => [{ ...HOG_TOKEN, balance: "250000000" }];
    fireEvent.focus(window);
    await waitFor(() =>
      expect(
        screen.getByTestId("account-view-total-balance"),
      ).toHaveTextContent("25"),
    );
  });

  it("offers to add a wallet when there is no software account", async () => {
    walletState = { ...wallet, accounts: [] };
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Add wallet" }));
    expect(await screen.findByText("Add account")).toBeInTheDocument();
  });

  it("loads the wallet again after a failed start", async () => {
    jest
      .spyOn(ApiInternal, "loadAccount")
      .mockRejectedValueOnce(new Error("Background unavailable"));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(
        screen.getByTestId("account-view-total-balance"),
      ).toHaveTextContent("12.5"),
    );
  });

  it("retries history after the first load fails", async () => {
    const hash = toBase58(bytes(0x77));
    let history = async (): Promise<unknown> => {
      throw new ThruputRequestError(-32603, "RPC unavailable");
    };
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.HISTORY ? history() : respond(action, input),
    );
    mount(`${ROUTES.thruput}/activity`);
    const retry = await screen.findByRole("button", { name: "Try again" });
    history = async () => ({
      rows: [{ id: "1", kind: "transaction", hash, height: "5" }],
      cursors: { tokens: {} },
      hasMore: false,
      unavailable: [],
      coverage: [],
    });
    fireEvent.click(retry);
    expect(await screen.findByText("Interacted")).toBeInTheDocument();
  });

  describe("at the end of the activity list", () => {
    // Reports the end of the list as on screen as soon as it is observed.
    class OnScreenObserver {
      private isConnected = true;
      constructor(private report: IntersectionObserverCallback) {}
      observe(target: Element) {
        queueMicrotask(() => {
          if (this.isConnected)
            this.report(
              [{ isIntersecting: true, target } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        });
      }
      disconnect() {
        this.isConnected = false;
      }
    }
    const page = (ids: string[], hasMore: boolean) => ({
      rows: ids.map((id, index) => ({
        id,
        kind: "transaction",
        hash: toBase58(bytes(0x90 + Number(id))),
        height: String(10 - index),
      })),
      cursors: { tokens: {}, next: ids.join() },
      hasMore,
      unavailable: [],
      coverage: [],
    });
    const historyCalls = () =>
      request.mock.calls.filter(
        ([action]) => action === ThruputUiAction.HISTORY,
      );

    beforeEach(() => {
      Object.defineProperty(window, "IntersectionObserver", {
        configurable: true,
        writable: true,
        value: OnScreenObserver,
      });
    });
    afterEach(() => {
      delete (window as { IntersectionObserver?: unknown })
        .IntersectionObserver;
    });

    it("loads older activity by itself", async () => {
      const respond = request.getMockImplementation()!;
      request.mockImplementation(async (action, input) => {
        if (action !== ThruputUiAction.HISTORY) return respond(action, input);
        return (input as { cursors?: unknown }).cursors
          ? page(["2"], false)
          : page(["1"], true);
      });
      mount(`${ROUTES.thruput}/activity`);
      await waitFor(() =>
        expect(screen.getAllByTestId("thruput-history-item")).toHaveLength(2),
      );
      expect(historyCalls()).toHaveLength(2);
      expect(historyCalls()[1][1]).toMatchObject({
        cursors: { next: "1" },
      });
      expect(
        screen.queryByTestId("thruput-activity-load-more"),
      ).not.toBeInTheDocument();
    });

    it("waits for the user after several empty pages", async () => {
      const respond = request.getMockImplementation()!;
      request.mockImplementation(async (action, input) =>
        action === ThruputUiAction.HISTORY
          ? page([], true)
          : respond(action, input),
      );
      mount(`${ROUTES.thruput}/activity`);
      const button = await screen.findByTestId("thruput-activity-load-more");
      expect(button).toHaveTextContent("Search older activity");
      expect(screen.getByText("No transactions to show")).toBeInTheDocument();
      expect(historyCalls()).toHaveLength(4);
      fireEvent.click(button);
      await waitFor(() => expect(historyCalls()).toHaveLength(5));
    });
  });

  it("does not carry a removal acknowledgement to another record", async () => {
    const saved = (hash: string, createdAt: number) => ({
      hash,
      networkHash: wallet.networkHash,
      network: ThruputNetwork.FUTURENET,
      signedTransaction: "0x00",
      account: account.address,
      createdAt,
      outcome: "unknown",
    });
    walletState = {
      ...wallet,
      outgoing: [
        saved(toBase58(bytes(0x81)), 2),
        saved(toBase58(bytes(0x82)), 1),
      ],
    } as ThruputState;
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.HISTORY
        ? {
            rows: [],
            cursors: { tokens: {} },
            hasMore: false,
            unavailable: [],
            coverage: [],
          }
        : respond(action, input),
    );
    mount(`${ROUTES.thruput}/activity`);
    const [first, second] = await screen.findAllByTestId(
      "thruput-history-item",
    );
    fireEvent.click(first);
    fireEvent.click(await screen.findByRole("checkbox"));
    expect(screen.getByRole("checkbox")).toBeChecked();
    fireEvent.click(second);
    await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked());
  });

  it("shows activity in Varial's layout, with details for each row", async () => {
    const hash = toBase58(bytes(0x78));
    const time = Date.UTC(2026, 11, 1, 12);
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.HISTORY
        ? {
            rows: [
              {
                id: "event:1",
                kind: "received",
                hash,
                height: "9",
                time,
                token: HOG_TOKEN,
                rawAmount: "10000000000",
                counterparty: recipient,
              },
            ],
            cursors: { tokens: {} },
            hasMore: false,
            unavailable: [],
            coverage: [],
          }
        : respond(action, input),
    );
    mount(`${ROUTES.thruput}/activity`);
    expect(await screen.findByText("December")).toBeInTheDocument();
    expect(screen.getByText("Received")).toBeInTheDocument();
    expect(screen.getByText("Native tokens")).toBeInTheDocument();
    expect(screen.getByText("+1000")).toBeInTheDocument();
    expect(screen.getByText("Dec 01")).toBeInTheDocument();
    expect(
      screen.queryByText(/incoming transfers for tracked tokens/),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("thruput-history-item"));
    const detail = await screen.findByTestId("ThruputActivityDetail");
    expect(detail).toHaveTextContent("Received Native tokens");
    expect(detail).toHaveTextContent("1000 Native tokens");
    expect(document.body).not.toHaveTextContent(/\bHOG\b/);
    expect(detail).toHaveTextContent(
      addressToStrkey(addressFromBase58(recipient)).slice(0, 6),
    );
  });

  it("shows a balance error without replacing the unknown balance with zero", async () => {
    portfolio = async () => {
      throw new ThruputRequestError(-32603, "RPC unavailable");
    };
    mount();
    expect(
      await screen.findByTestId("thruput-balances-error"),
    ).toHaveTextContent("Wallet request failed");
    expect(screen.getByTestId("account-view-total-balance")).toHaveTextContent(
      "—",
    );
  });

  it("asks the user to confirm a Futurenet reset", async () => {
    portfolio = async () => {
      throw new ThruputRequestError(4901, "Thruput network identity changed");
    };
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Use the new network" }),
    );
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.RESET_NETWORK),
    );
  });
});

describe("Thruput approval windows", () => {
  const connectReview = (accounts = [account]) => ({
    id: "request-1",
    origin: "https://app.example.com",
    networkHash: wallet.networkHash,
    accounts,
  });
  const respondWith = (review: unknown) => {
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.APPROVAL ? review : respond(action, input),
    );
  };
  const decisions = () =>
    request.mock.calls.filter(([action]) => action === ThruputUiAction.DECIDE);

  it("asks to connect in Varial's connect sheet", async () => {
    respondWith(connectReview());
    mount(`${ROUTES.thruput}?approval=request-1`);
    const sheet = await screen.findByTestId("thruput-connect");
    expect(sheet).toHaveTextContent("app.example.com");
    expect(sheet).toHaveTextContent("Connection Request");
    // The unit tests do not interpolate translations.
    expect(sheet).toHaveTextContent("Allow {{domain}} to view your wallet");
    expect(screen.getByTestId("thruput-account-key")).toHaveTextContent(
      shortAddress(account.address),
    );
    expect(sheet).toHaveTextContent("Thruput · Futurenet");

    fireEvent.click(screen.getByTestId("thruput-approval-confirm"));
    await waitFor(() =>
      expect(decisions()[0][1]).toEqual({
        id: "request-1",
        accepted: true,
        accounts: [account.address],
      }),
    );
  });

  it("lets the user choose the accounts to connect", async () => {
    respondWith(connectReview([account, importedAccount]));
    mount(`${ROUTES.thruput}?approval=request-1`);
    const rows = await screen.findAllByTestId("thruput-connect-account");
    expect(rows).toHaveLength(2);
    fireEvent.click(screen.getByLabelText("Account 1"));
    expect(screen.getByTestId("thruput-approval-confirm")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Imported 1"));
    fireEvent.click(screen.getByTestId("thruput-approval-confirm"));
    await waitFor(() =>
      expect(decisions()[0][1]).toMatchObject({
        accepted: true,
        accounts: [importedAccount.address],
      }),
    );
  });

  const signReview = () => ({
    ...connectReview(),
    account: account.address,
    transaction: {
      root: account.address,
      method: "execute",
      gasLimit: "1000000",
      expiryHeight: "120",
      nonce: "7",
      calls: [
        {
          target: HOG_TOKEN.address,
          entrypoint: "transfer",
          gasLimit: "500000",
          calldata: "0xabcdef",
          tokens: [],
          transfer: {
            recipient,
            rawAmount: "10000000000",
            displayAmount: "1000",
            symbol: "HOG",
          },
        },
      ],
      grants: [],
      attachedContracts: [],
    },
  });

  it("asks to sign in Varial's Confirm Transaction sheet", async () => {
    respondWith(signReview());
    mount(`${ROUTES.thruput}?approval=request-1`);
    const sheet = await screen.findByTestId("thruput-sign");
    expect(sheet).toHaveTextContent("Confirm Transaction");
    expect(screen.getByTestId("thruput-sign-domain")).toHaveTextContent(
      "app.example.com",
    );
    expect(screen.getByTestId("thruput-review-amount")).toHaveTextContent(
      "1000 Native tokens",
    );
    expect(screen.getByTestId("thruput-review-recipient")).toHaveTextContent(
      shortAddress(recipient),
    );
    expect(screen.getByTestId("thruput-account-key")).toHaveTextContent(
      shortAddress(account.address),
    );
    expect(sheet).toHaveTextContent("Thruput · Futurenet");
    expect(sheet).toHaveTextContent("FeeNone");

    fireEvent.click(screen.getByTestId("thruput-transaction-details-button"));
    const details = screen.getByTestId("thruput-transaction-details");
    expect(details).toHaveTextContent("DefaultWallet.execute");
    expect(details).toHaveTextContent(displayAddress(recipient));
    expect(details).toHaveTextContent("0xabcdef");

    fireEvent.click(screen.getByTestId("thruput-approval-confirm"));
    await waitFor(() =>
      expect(decisions()[0][1]).toMatchObject({
        id: "request-1",
        accepted: true,
      }),
    );
  });

  it("asks to sign an operation with the request that the wallet typed", async () => {
    respondWith({
      ...connectReview(),
      account: account.address,
      operation: {
        verifyingContract: HOG_TOKEN.address,
        verifyingContractName: "Native token",
        requestType: "Permit",
        request: "Permit({ amount: 2000 })",
        expiryHeight: "120",
        blocksLeft: "20",
        nonce: "7",
      },
    });
    mount(`${ROUTES.thruput}?approval=request-1`);
    const sheet = await screen.findByTestId("thruput-sign");
    expect(sheet).toHaveTextContent("Sign Operation");
    expect(sheet).toHaveTextContent("in your account's name until the expiry");
    expect(screen.getByTestId("thruput-operation-contract")).toHaveTextContent(
      `Native token · ${shortAddress(HOG_TOKEN.address)}`,
    );
    expect(screen.getByTestId("thruput-operation-type")).toHaveTextContent(
      "Permit",
    );
    expect(screen.getByTestId("thruput-operation-request")).toHaveTextContent(
      "Permit({ amount: 2000 })",
    );
    expect(sheet).toHaveTextContent(displayAddress(HOG_TOKEN.address));
    // An operation is not a transaction: no fee and no details pane.
    expect(sheet).not.toHaveTextContent("Fee");
    expect(
      screen.queryByTestId("thruput-transaction-details-button"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("thruput-approval-confirm"));
    await waitFor(() =>
      expect(decisions()[0][1]).toMatchObject({
        id: "request-1",
        accepted: true,
      }),
    );
  });

  it("numbers each grant after the grant that passes it on", () => {
    const consumer = HOG_TOKEN.address;
    expect(
      numberedGrants(
        // A grant that passes on two, the second of which passes on one.
        [
          {
            consumer,
            payload: "0x",
            children: [
              { consumer, payload: "0x", children: [] },
              {
                consumer,
                payload: "0x",
                children: [{ consumer, payload: "0x", children: [] }],
              },
            ],
          },
          { consumer: null, payload: "0x", children: [] },
        ],
      ).map(({ number }) => number),
    ).toEqual(["1", "1.1", "1.2", "1.2.1", "2"]);
  });

  it("shows every grant and the auth tokens that each call gets", async () => {
    const consumer = HOG_TOKEN.address;
    const review = signReview();
    respondWith({
      ...review,
      transaction: {
        ...review.transaction,
        grants: [
          {
            consumer,
            payload: "0x0102",
            children: [{ consumer, payload: "0x03", children: [] }],
          },
          { consumer: null, payload: "0xabcd", children: [] },
        ],
        calls: [
          {
            ...review.transaction.calls[0],
            tokens: [
              { kind: "minted", grant: "1" },
              { kind: "returned", call: "2", index: "1" },
            ],
          },
        ],
      },
    });
    mount(`${ROUTES.thruput}?approval=request-1`);
    const sheet = await screen.findByTestId("thruput-sign");
    expect(sheet).toHaveTextContent("authority in your account's name");
    const grants = screen.getAllByTestId("thruput-review-grant");
    expect(grants.map((row) => row.textContent)).toEqual([
      shortAddress(consumer),
      shortAddress(consumer),
      "Unreadable",
    ]);
    // The test translation shows keys, without their values.
    expect(screen.getByTestId("thruput-review-tokens")).toHaveTextContent(
      "Grant {{number}}, Token {{index}} from call {{call}}",
    );

    expect(sheet).toHaveTextContent(
      "A token from an earlier call can carry a grant above.",
    );

    fireEvent.click(screen.getByTestId("thruput-transaction-details-button"));
    const details = screen.getAllByTestId("thruput-details-grant");
    expect(details).toHaveLength(3);
    expect(details[0]).toHaveTextContent(displayAddress(consumer));
    expect(details[1]).toHaveTextContent("0x03");
    expect(details[2]).toHaveTextContent("The wallet cannot read this grant");
    expect(details[2]).toHaveTextContent("0xabcd");
  });

  it("simulates the invocation in the transaction details", async () => {
    respondWith(signReview());
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.SIMULATE
        ? { output: { result: "return" } }
        : respond(action, input),
    );
    mount(`${ROUTES.thruput}?approval=request-1`);
    fireEvent.click(
      await screen.findByTestId("thruput-transaction-details-button"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Simulate invocation" }),
    );
    expect(await screen.findByText(/"result": "return"/)).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(ThruputUiAction.SIMULATE, {
      id: "request-1",
      account: account.address,
    });
  });

  it("rejects the request with Cancel", async () => {
    respondWith(connectReview());
    mount(`${ROUTES.thruput}?approval=request-1`);
    fireEvent.click(await screen.findByTestId("thruput-approval-cancel"));
    await waitFor(() =>
      expect(decisions()[0][1]).toMatchObject({ accepted: false }),
    );
  });
});

describe("Thruput screens", () => {
  it("shows the receive screen with Varial's layout and copies the Z address", async () => {
    const writeText = jest.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    mount(ROUTES.thruputReceive);
    const zAddress = addressToStrkey(bytes(0x12));
    expect(
      await screen.findByTestId("thruput-receive-account-name"),
    ).toHaveTextContent("Account 1");
    expect(screen.getByTestId("thruput-receive-address")).toHaveTextContent(
      `${zAddress.slice(0, 4)}…${zAddress.slice(-4)}`,
    );
    expect(screen.getByTestId("thruput-receive-qr")).toBeInTheDocument();
    expect(
      screen.getByText("This address supports Thruput network."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Copy wallet address" }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(zAddress));
  });
});

describe("Thruput Send", () => {
  const preparedTransfer = {
    id: "transfer-1",
    networkHash: wallet.networkHash,
    review: {
      root: account.address,
      method: "execute",
      gasLimit: "1000000",
      expiryHeight: "120",
      nonce: "7",
      calls: [
        {
          target: HOG_TOKEN.address,
          entrypoint: "transfer",
          gasLimit: "500000",
          calldata: "0xabcdef",
          tokens: [],
          transfer: {
            recipient,
            rawAmount: "15000000",
            displayAmount: "1.5",
            symbol: "HOG",
          },
        },
      ],
      grants: [],
      attachedContracts: [],
    },
  };
  const respondToSend = (
    send: () => Promise<unknown>,
    {
      prepare = async (): Promise<unknown> => preparedTransfer,
      observe = async (): Promise<unknown> => ({
        committed: true,
        success: true,
      }),
    } = {},
  ) => {
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) => {
      if (action === ThruputUiAction.PREPARE_TRANSFER) return prepare();
      if (action === ThruputUiAction.SEND) return send();
      if (action === ThruputUiAction.OBSERVE) return observe();
      return respond(action, input);
    });
  };
  const sends = () =>
    request.mock.calls.filter(([action]) => action === ThruputUiAction.SEND);
  const chooseNativeToken = async () => {
    fireEvent.click((await screen.findAllByTestId("thruput-send-token"))[0]);
  };
  const enterRecipient = (value: string) =>
    fireEvent.change(screen.getByTestId("thruput-send-to-input"), {
      target: { value },
    });
  const reviewSend = async () => {
    await chooseNativeToken();
    enterRecipient(addressToStrkey(bytes(0x56)));
    fireEvent.click(screen.getByTestId("thruput-send-to-continue"));
    fireEvent.change(screen.getByTestId("thruput-send-amount"), {
      target: { value: "1.5" },
    });
    fireEvent.click(screen.getByTestId("thruput-send-review-button"));
    return screen.findByTestId("thruput-send-review");
  };

  it("lists the tokens, then asks for a Thruput address", async () => {
    mount(ROUTES.thruputSend);
    const rows = await screen.findAllByTestId("thruput-send-token");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Native tokens");
    expect(rows[0]).toHaveTextContent("12.5 Native tokens");
    expect(rows[1]).toHaveTextContent("0 MINE");
    fireEvent.click(rows[0]);
    expect(screen.getByText("Send to")).toBeInTheDocument();
    enterRecipient("not an address");
    expect(
      screen.getByText("Enter a valid Thruput address."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("thruput-send-to-continue")).toBeNull();
    enterRecipient(addressToStrkey(bytes(0x56)));
    expect(screen.getByTestId("thruput-send-to-suggestion")).toHaveTextContent(
      shortAddress(recipient),
    );
    fireEvent.click(screen.getByTestId("thruput-send-to-continue"));
    expect(screen.getByTestId("thruput-send-recipient")).toHaveTextContent(
      shortAddress(recipient),
    );
    expect(screen.getByTestId("thruput-send-fee")).toHaveTextContent("None");
    expect(screen.getByTestId("thruput-send-review-button")).toHaveTextContent(
      "Enter an amount",
    );
  });

  it("offers the wallet's other accounts as recipients", async () => {
    walletState = { ...wallet, accounts: [account, importedAccount] };
    mount(ROUTES.thruputSend);
    await chooseNativeToken();
    const rows = screen.getAllByTestId("thruput-send-to-account");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(
      `Imported 1 (${shortAddress(importedAccount.address)})`,
    );
    fireEvent.click(rows[0]);
    expect(screen.getByTestId("thruput-send-recipient")).toHaveTextContent(
      "Imported 1",
    );
  });

  it("fills the amount from the balance and stops at the balance", async () => {
    mount(ROUTES.thruputSend);
    await chooseNativeToken();
    enterRecipient(addressToStrkey(bytes(0x56)));
    fireEvent.click(screen.getByTestId("thruput-send-to-continue"));
    expect(screen.getByTestId("thruput-send-available")).toHaveTextContent(
      "12.5 Native tokens available",
    );
    fireEvent.click(screen.getByTestId("SendAmountSetMax"));
    expect(screen.getByTestId("thruput-send-amount")).toHaveValue("12.5");
    fireEvent.click(screen.getByText("50%"));
    expect(screen.getByTestId("thruput-send-amount")).toHaveValue("6.25");
    fireEvent.change(screen.getByTestId("thruput-send-amount"), {
      target: { value: "13" },
    });
    expect(
      screen.getByText(
        "Insufficient balance. Maximum spendable: {{amount}} {{symbol}}",
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId("thruput-send-review-button")).toBeDisabled();
  });

  it("reviews the prepared transfer and sends it by its ID", async () => {
    respondToSend(async () => ({ hash: "transfer-hash" }));
    mount(ROUTES.thruputSend);
    const sheet = await reviewSend();
    expect(request).toHaveBeenCalledWith(ThruputUiAction.PREPARE_TRANSFER, {
      account: account.address,
      token: HOG_TOKEN.address,
      recipient,
      amount: "1.5",
    });
    expect(sheet).toHaveTextContent("Review send");
    expect(screen.getByTestId("thruput-review-amount")).toHaveTextContent(
      "1.5 Native tokens",
    );
    expect(screen.getByTestId("thruput-review-recipient")).toHaveTextContent(
      shortAddress(recipient),
    );
    expect(screen.getByTestId("thruput-review-fee")).toHaveTextContent("None");
    expect(screen.getByTestId("thruput-send-review")).toHaveTextContent(
      "Thruput · Futurenet",
    );
    fireEvent.click(screen.getByTestId("thruput-transaction-details-button"));
    expect(screen.getByTestId("thruput-transaction-details")).toHaveTextContent(
      "0xabcdef",
    );
    expect(sends()).toHaveLength(0);
  });

  it("shows Sending, then Sent! after the user confirms", async () => {
    let resolveSend!: (value: unknown) => void;
    respondToSend(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    mount(ROUTES.thruputSend);
    await reviewSend();
    fireEvent.click(screen.getByTestId("thruput-send-confirm"));
    expect(await screen.findByTestId("thruput-sending")).toHaveTextContent(
      "Sending",
    );
    expect(sends()).toEqual([
      [ThruputUiAction.SEND, { account: account.address, id: "transfer-1" }],
    ]);
    resolveSend({ hash: "transfer-hash" });
    expect(await screen.findByText("Sent!")).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(ThruputUiAction.OBSERVE, {
      hash: "transfer-hash",
      networkHash: wallet.networkHash,
    });
    expect(screen.getByTestId("thruput-sending")).toHaveTextContent(
      "1.5 Native tokens",
    );
    expect(screen.getByTestId("thruput-send-done")).toBeInTheDocument();
  });

  it("does not show Sent! for a transfer that fails on the network", async () => {
    respondToSend(async () => ({ hash: "transfer-hash" }), {
      observe: async () => ({ committed: true, success: false }),
    });
    mount(ROUTES.thruputSend);
    await reviewSend();
    fireEvent.click(screen.getByTestId("thruput-send-confirm"));
    expect(await screen.findByTestId("thruput-send-failed")).toHaveTextContent(
      "The transfer failed on the network.",
    );
    expect(screen.queryByText("Sent!")).toBeNull();
  });

  it("shows the recipient of the prepared transfer in the review", async () => {
    const decoded = toBase58(bytes(0x57));
    respondToSend(async () => ({ hash: "transfer-hash" }), {
      prepare: async () => ({
        ...preparedTransfer,
        review: {
          ...preparedTransfer.review,
          calls: [
            {
              ...preparedTransfer.review.calls[0],
              transfer: {
                ...preparedTransfer.review.calls[0].transfer,
                recipient: decoded,
              },
            },
          ],
        },
      }),
    });
    mount(ROUTES.thruputSend);
    const sheet = await reviewSend();
    expect(sheet).toHaveTextContent(shortAddress(decoded));
    expect(sheet).not.toHaveTextContent(shortAddress(recipient));
  });

  it("drops a review of a transfer that the user changed meanwhile", async () => {
    let resolvePrepare!: (value: unknown) => void;
    respondToSend(async () => ({ hash: "transfer-hash" }), {
      prepare: () =>
        new Promise((resolve) => {
          resolvePrepare = resolve;
        }),
    });
    mount(ROUTES.thruputSend);
    await chooseNativeToken();
    enterRecipient(addressToStrkey(bytes(0x56)));
    fireEvent.click(screen.getByTestId("thruput-send-to-continue"));
    fireEvent.change(screen.getByTestId("thruput-send-amount"), {
      target: { value: "1.5" },
    });
    fireEvent.click(screen.getByTestId("thruput-send-review-button"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        ThruputUiAction.PREPARE_TRANSFER,
        expect.anything(),
      ),
    );
    fireEvent.change(screen.getByTestId("thruput-send-amount"), {
      target: { value: "2" },
    });
    await act(async () => resolvePrepare(preparedTransfer));
    expect(screen.queryByTestId("thruput-send-review")).toBeNull();
    expect(screen.getByTestId("thruput-send-review-button")).toBeEnabled();
  });

  it("chooses a token with the keyboard", async () => {
    mount(ROUTES.thruputSend);
    const rows = await screen.findAllByTestId("thruput-send-token");
    fireEvent.keyDown(rows[0], { key: "Enter" });
    expect(screen.getByText("Send to")).toBeInTheDocument();
  });

  it("keeps the background awake while the review is open", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    try {
      respondToSend(async () => ({ hash: "transfer-hash" }));
      mount(ROUTES.thruputSend);
      await reviewSend();
      const modeCalls = () =>
        request.mock.calls.filter(([action]) => action === ThruputUiAction.MODE)
          .length;
      const before = modeCalls();
      await act(async () => {
        jest.advanceTimersByTime(20_000);
      });
      expect(modeCalls()).toBe(before + 1);
      fireEvent.click(screen.getByTestId("thruput-send-cancel"));
      await waitFor(() =>
        expect(screen.queryByTestId("thruput-send-review")).toBeNull(),
      );
      const closed = modeCalls();
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(modeCalls()).toBe(closed);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not send when the user cancels the review", async () => {
    respondToSend(async () => ({ hash: "transfer-hash" }));
    mount(ROUTES.thruputSend);
    await reviewSend();
    fireEvent.click(screen.getByTestId("thruput-send-cancel"));
    await waitFor(() =>
      expect(screen.queryByTestId("thruput-send-review")).toBeNull(),
    );
    expect(sends()).toHaveLength(0);
  });

  it("shows the error when a send fails before broadcast", async () => {
    respondToSend(async () => {
      throw new ThruputRequestError(4100, "Review the transfer again");
    });
    mount(ROUTES.thruputSend);
    await reviewSend();
    fireEvent.click(screen.getByTestId("thruput-send-confirm"));
    expect(await screen.findByTestId("thruput-send-failed")).toHaveTextContent(
      "Review the transfer again",
    );
  });

  it("opens Activity when the outcome of a send is not known", async () => {
    respondToSend(async () => {
      throw new ThruputRequestError(4900, "Submission outcome unknown.");
    });
    mount(ROUTES.thruputSend);
    await reviewSend();
    fireEvent.click(screen.getByTestId("thruput-send-confirm"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        ThruputUiAction.HISTORY,
        expect.anything(),
      ),
    );
    expect(screen.queryByTestId("thruput-send-failed")).toBeNull();
    expect(sends()).toHaveLength(1);
  });
});

describe("Thruput token details", () => {
  const transfer = (
    id: string,
    token: typeof userToken,
    rawAmount: string,
  ) => ({
    id,
    kind: "received",
    hash: toBase58(bytes(0xa0 + Number(id))),
    height: "10",
    time: Date.UTC(2026, 10, Number(id)),
    token,
    rawAmount,
    counterparty: recipient,
  });
  const respondWithHistory = () => {
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.HISTORY
        ? {
            rows: [
              transfer("1", HOG_TOKEN as typeof userToken, "10000000"),
              transfer("2", userToken, "2000000"),
            ],
            cursors: { tokens: {} },
            hasMore: false,
            unavailable: [],
            coverage: [],
          }
        : respond(action, input),
    );
  };
  const openToken = async (name: string) => {
    const rows = await screen.findAllByTestId("thruput-token-row");
    fireEvent.click(rows.find((row) => row.textContent?.includes(name))!);
    return screen.findByTestId("thruput-token-detail");
  };

  it("shows the native token's balance and only its transfers", async () => {
    respondWithHistory();
    mount();
    const detail = await openToken("Native tokens");
    expect(screen.getByTestId("thruput-token-balance")).toHaveTextContent(
      "12.5 Native tokens",
    );
    const items = await within(detail).findAllByTestId("thruput-history-item");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("1");
    expect(detail).not.toHaveTextContent("MINE");
  });

  it("keeps a send that the history has not found yet", async () => {
    respondWithHistory();
    walletState = {
      ...wallet,
      outgoing: [
        {
          hash: toBase58(bytes(0x81)),
          networkHash: wallet.networkHash,
          network: ThruputNetwork.FUTURENET,
          signedTransaction: "0x00",
          account: account.address,
          createdAt: Date.UTC(2026, 10, 3),
          outcome: "unknown",
        },
      ],
    } as ThruputState;
    mount();
    const detail = await openToken("MINE");
    await waitFor(() =>
      expect(
        within(detail).getAllByTestId("thruput-history-item"),
      ).toHaveLength(2),
    );
  });

  it("opens from the token_detail parameter that Send returns with", async () => {
    respondWithHistory();
    mount(`/?token_detail=${userToken.address}`);
    const detail = await screen.findByTestId("thruput-token-detail");
    expect(screen.getByTestId("thruput-token-balance")).toHaveTextContent(
      "0 MINE",
    );
    expect(
      await within(detail).findAllByTestId("thruput-history-item"),
    ).toHaveLength(1);
  });

  it("removes a token that the user added after the user confirms", async () => {
    respondWithHistory();
    mount();
    await openToken("MINE");
    fireEvent.click(screen.getByTestId("thruput-token-options"));
    fireEvent.click(await screen.findByTestId("thruput-token-remove"));
    const sheet = await screen.findByTestId("thruput-remove-token-sheet");
    expect(sheet).toHaveTextContent("Remove Token");
    expect(sheet).toHaveTextContent(
      "Your balance stays in your account. You can add the token again at any time.",
    );
    fireEvent.click(screen.getByTestId("thruput-token-confirm"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.REMOVE_TOKEN, {
        account: account.address,
        token: userToken.address,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("thruput-token-detail")).toBeNull(),
    );
  });

  it("does not offer Remove for the native token", async () => {
    respondWithHistory();
    mount();
    await openToken("Native tokens");
    fireEvent.click(screen.getByTestId("thruput-token-options"));
    expect(await screen.findByText("Copy address")).toBeInTheDocument();
    expect(screen.queryByTestId("thruput-token-remove")).toBeNull();
  });

  // Send keeps the steps it has shown, hidden; this is the open step's back button.
  const visibleBack = () =>
    within(
      document.querySelector<HTMLElement>(
        ".Send__step:not(.Send__step--hidden)",
      )!,
    ).getByTestId("BackButton");

  it("opens Send at Send to with the token, and returns to the details", async () => {
    respondWithHistory();
    mount();
    await openToken("Native tokens");
    fireEvent.click(screen.getByTestId("thruput-token-send"));
    expect(await screen.findByText("Send to")).toBeInTheDocument();
    expect(screen.queryByTestId("thruput-send-token")).toBeNull();
    // Back from Send to closes Send, as nothing came before it.
    fireEvent.click(visibleBack());
    expect(
      await screen.findByTestId("thruput-token-detail"),
    ).toBeInTheDocument();
  });

  it("closes Send from the amount back to the token's details", async () => {
    respondWithHistory();
    mount();
    await openToken("Native tokens");
    fireEvent.click(screen.getByTestId("thruput-token-send"));
    fireEvent.change(await screen.findByTestId("thruput-send-to-input"), {
      target: { value: addressToStrkey(bytes(0x56)) },
    });
    fireEvent.click(screen.getByTestId("thruput-send-to-continue"));
    expect(screen.getByTestId("thruput-send-review-button")).toHaveTextContent(
      "Enter an amount",
    );
    fireEvent.click(visibleBack());
    const detail = await screen.findByTestId("thruput-token-detail");
    expect(
      within(detail).getByTestId("thruput-token-balance"),
    ).toHaveTextContent("12.5 Native tokens");
  });

  it("does not offer Send without a balance", async () => {
    respondWithHistory();
    mount();
    await openToken("MINE");
    expect(screen.queryByTestId("thruput-token-send")).toBeNull();
  });

  it("lets the user choose a token when Send opens with one the wallet does not track", async () => {
    mount(
      `${ROUTES.thruputSend}?asset=${toBase58(bytes(0x99))}&return_to=token_detail`,
    );
    expect(await screen.findAllByTestId("thruput-send-token")).toHaveLength(2);
  });
});

describe("Thruput add token", () => {
  const respondToLookup = (lookup: (token: string) => Promise<unknown>) => {
    const respond = request.getMockImplementation()!;
    request.mockImplementation(async (action, input) =>
      action === ThruputUiAction.LOOKUP_TOKEN
        ? lookup((input as { token: string }).token)
        : respond(action, input),
    );
  };
  const search = async (value: string) => {
    fireEvent.change(await screen.findByTestId("thruput-token-search"), {
      target: { value },
    });
  };
  const calls = (action: ThruputUiAction) =>
    request.mock.calls.filter(([name]) => name === action);

  it("looks up the token and adds it after the user confirms", async () => {
    respondToLookup(async (token) => ({
      ...userToken,
      address: token,
      tracked: false,
    }));
    mount(ROUTES.thruputAddToken);
    await search(addressToStrkey(bytes(0x66)));
    const row = await screen.findByTestId("thruput-token-result");
    expect(row).toHaveTextContent("MINE");
    expect(row).toHaveTextContent(shortAddress(userToken.address));
    expect(calls(ThruputUiAction.LOOKUP_TOKEN)[0][1]).toEqual({
      account: account.address,
      token: userToken.address,
    });
    expect(calls(ThruputUiAction.ADD_TOKEN)).toHaveLength(0);

    fireEvent.click(screen.getByTestId("thruput-token-add"));
    const sheet = await screen.findByTestId("thruput-add-token-sheet");
    expect(sheet).toHaveTextContent("Add Token");
    expect(sheet).toHaveTextContent(
      "Token names and symbols are supplied by the contract and are not verified.",
    );
    fireEvent.click(screen.getByTestId("thruput-token-confirm"));
    await waitFor(() =>
      expect(calls(ThruputUiAction.ADD_TOKEN)[0][1]).toEqual({
        account: account.address,
        token: userToken.address,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("thruput-token-add")).toBeNull(),
    );
  });

  it("shows a tracked token without an Add button", async () => {
    respondToLookup(async (token) => ({
      ...HOG_TOKEN,
      address: token,
      tracked: true,
    }));
    mount(ROUTES.thruputAddToken);
    await search(addressToStrkey(addressFromBase58(HOG_TOKEN.address)));
    const row = await screen.findByTestId("thruput-token-result");
    expect(row).toHaveTextContent("Native tokens");
    expect(screen.queryByTestId("thruput-token-add")).toBeNull();
  });

  it("stops the spinner when the search is cleared during a lookup", async () => {
    respondToLookup(() => new Promise(() => {}));
    mount(ROUTES.thruputAddToken);
    await search(addressToStrkey(bytes(0x66)));
    await waitFor(
      () =>
        expect(document.querySelector(".SearchResults__loader")).not.toBeNull(),
      { timeout: 3000 },
    );
    await search("");
    expect(document.querySelector(".SearchResults__loader")).toBeNull();
  });

  it("explains a wallet problem instead of a missing token", async () => {
    respondToLookup(async () => {
      throw new ThruputRequestError(4901, "Thruput network identity changed");
    });
    mount(ROUTES.thruputAddToken);
    await search(addressToStrkey(bytes(0x66)));
    expect(
      await screen.findByTestId("thruput-token-lookup-error"),
    ).toHaveTextContent(
      "The Thruput network changed. Check the network and try again.",
    );
    expect(screen.queryByText("Asset not found")).toBeNull();
  });

  it("explains an invalid address and a missing token", async () => {
    respondToLookup(async () => {
      throw new ThruputRequestError(-32603, "Not a token");
    });
    mount(ROUTES.thruputAddToken);
    await search("not an address");
    expect(
      screen.getByText("Enter a valid Thruput address."),
    ).toBeInTheDocument();
    await search(addressToStrkey(bytes(0x66)));
    expect(await screen.findByText("Asset not found")).toBeInTheDocument();
    expect(screen.queryByTestId("thruput-token-result")).toBeNull();
  });
});

describe("Thruput network settings", () => {
  const custom = {
    id: "custom:6f1d0a55-2a7e-4c8e-9b1a-2f6f3c1d4e5a" as const,
    name: "My node",
    rpcUrl: "https://rpc.example.com",
    networkHash: probedHash,
  };
  const browser = () => jest.requireMock("webextension-polyfill");
  const openNetwork = async (name: string) => {
    const rows = await screen.findAllByTestId("thruput-network-row");
    fireEvent.click(rows.find((row) => row.textContent?.includes(name))!);
    return screen.findByText("Network settings", {
      selector: ".SubviewHeader *, .View__header *",
    });
  };
  const respondTo = (
    action: ThruputUiAction,
    respond: (input: unknown) => Promise<unknown>,
  ) => {
    const fallback = request.getMockImplementation()!;
    request.mockImplementation(async (next, input) =>
      next === action ? respond(input) : fallback(next, input),
    );
  };

  beforeEach(() => {
    walletState = { ...wallet, customNetworks: [custom] };
  });

  it("lists the networks in Varial's layout and selects one", async () => {
    mount(ROUTES.networkSettings);
    const rows = await screen.findAllByTestId("thruput-network-row");
    expect(rows[0]).toHaveTextContent("Thruput Futurenet");
    expect(rows[rows.length - 1]).toHaveTextContent("My node");
    expect(screen.getByText("Network settings")).toBeInTheDocument();
    expect(screen.queryByText("Stellar networks")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Current Network"), {
      target: { value: custom.id },
    });
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.NETWORK, {
        network: custom.id,
      }),
    );
  });

  it("shows a built-in network read-only, with its identity", async () => {
    mount(ROUTES.networkSettings);
    await openNetwork("Thruput Futurenet");
    expect(screen.queryByRole("group", { name: "Chain" })).toBeNull();
    expect(screen.getByLabelText("Name")).toBeDisabled();
    expect(screen.getByLabelText("Name")).toHaveValue("Thruput Futurenet");
    expect(screen.getByLabelText("RPC URL")).toBeDisabled();
    expect(screen.getByTestId("thruput-network-hash")).toHaveValue(
      wallet.networkHash,
    );
    expect(screen.getByLabelText("Faucet URL")).toHaveValue(
      "https://faucet.thruput.network",
    );
    expect(screen.queryByTestId("thruput-network-remove")).toBeNull();
    expect(screen.queryByTestId("thruput-network-save")).toBeNull();
  });

  it("renames a custom network without asking for its RPC host", async () => {
    mount(ROUTES.networkSettings);
    await openNetwork("My node");
    expect(screen.getByTestId("thruput-network-hash")).toHaveValue(probedHash);
    expect(screen.getByTestId("thruput-network-save")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Dev node" },
    });
    fireEvent.click(screen.getByTestId("thruput-network-save"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.EDIT_NETWORK, {
        network: custom.id,
        name: "Dev node",
        rpcUrl: custom.rpcUrl,
      }),
    );
    expect(browser().permissions.request).not.toHaveBeenCalled();
    expect(
      await screen.findAllByTestId("thruput-network-row"),
    ).not.toHaveLength(0);
  });

  it("asks for a new RPC host, and explains an RPC of another network", async () => {
    respondTo(ThruputUiAction.EDIT_NETWORK, async () => {
      throw new ThruputRequestError(4901, "This RPC is a different network");
    });
    mount(ROUTES.networkSettings);
    await openNetwork("My node");
    fireEvent.change(screen.getByLabelText("RPC URL"), {
      target: { value: "https://other.example.com" },
    });
    fireEvent.click(screen.getByTestId("thruput-network-save"));
    expect(
      await screen.findByText(
        "This RPC is a different network. Add it as a new network.",
      ),
    ).toBeInTheDocument();
    expect(browser().permissions.request).toHaveBeenCalledWith({
      origins: ["https://other.example.com/*"],
    });
  });

  it("returns to Settings with Back after the user saves a network", async () => {
    mount([ROUTES.settings, ROUTES.networkSettings]);
    await openNetwork("My node");
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Dev node" },
    });
    fireEvent.click(screen.getByTestId("thruput-network-save"));
    expect(
      await screen.findAllByTestId("thruput-network-row"),
    ).not.toHaveLength(0);
    fireEvent.click(screen.getByTestId("BackButton"));
    expect(await screen.findByText("Varial settings")).toBeInTheDocument();
  });

  it("shows the Futurenet identity that the user confirmed in a reset", async () => {
    walletState = {
      ...wallet,
      network: custom.id,
      networkHash: probedHash,
      customNetworks: [custom],
      futurenetHash: resetFuturenetHash,
    };
    mount(ROUTES.networkSettings);
    await openNetwork("Thruput Futurenet");
    expect(screen.getByTestId("thruput-network-hash")).toHaveValue(
      resetFuturenetHash,
    );
  });

  it("explains a denied RPC host when the user moves a network", async () => {
    browser().permissions.request.mockResolvedValueOnce(false);
    mount(ROUTES.networkSettings);
    await openNetwork("My node");
    fireEvent.change(screen.getByLabelText("RPC URL"), {
      target: { value: "https://other.example.com" },
    });
    fireEvent.click(screen.getByTestId("thruput-network-save"));
    expect(
      await screen.findByText("Allow access to this RPC to save the network."),
    ).toBeInTheDocument();
    expect(request).not.toHaveBeenCalledWith(
      ThruputUiAction.EDIT_NETWORK,
      expect.anything(),
    );
  });

  it("does not remove the network in use", async () => {
    walletState = {
      ...wallet,
      network: custom.id,
      networkHash: probedHash,
      customNetworks: [custom],
    };
    mount(ROUTES.networkSettings);
    await openNetwork("My node");
    fireEvent.click(screen.getByTestId("thruput-network-remove"));
    expect(await screen.findByText("Network is in use")).toBeInTheDocument();
    expect(request).not.toHaveBeenCalledWith(
      ThruputUiAction.REMOVE_NETWORK,
      expect.anything(),
    );
  });

  it("removes a custom network after the user confirms", async () => {
    mount(ROUTES.networkSettings);
    await openNetwork("My node");
    fireEvent.click(screen.getByTestId("thruput-network-remove"));
    expect(
      await screen.findByText("Confirm removing Network"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("thruput-network-remove-confirm"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.REMOVE_NETWORK, {
        network: custom.id,
      }),
    );
    expect(
      await screen.findAllByTestId("thruput-network-row"),
    ).not.toHaveLength(0);
  });

  it("asks for the RPC host, shows the network identity, then adds the network", async () => {
    mount(ROUTES.networkSettings);
    fireEvent.click(
      await screen.findByRole("button", { name: "Add custom network" }),
    );
    expect(screen.getByTestId("thruput-network-add")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Localnet" },
    });
    fireEvent.change(screen.getByLabelText("RPC URL"), {
      target: { value: "http://127.0.0.1:9545" },
    });
    fireEvent.click(screen.getByLabelText("Switch to this network"));
    fireEvent.click(screen.getByTestId("thruput-network-add"));
    expect(await screen.findByTestId("thruput-probed-hash")).toHaveTextContent(
      probedHash,
    );
    expect(browser().permissions.request).toHaveBeenCalledWith({
      origins: ["http://127.0.0.1/*"],
    });
    expect(request).not.toHaveBeenCalledWith(
      ThruputUiAction.ADD_NETWORK,
      expect.anything(),
    );
    fireEvent.click(screen.getByTestId("thruput-network-identity-confirm"));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(ThruputUiAction.ADD_NETWORK, {
        name: "Localnet",
        rpcUrl: "http://127.0.0.1:9545",
        networkHash: probedHash,
        select: true,
      }),
    );
    expect(
      await screen.findAllByTestId("thruput-network-row"),
    ).not.toHaveLength(0);
  });

  it("shows Varial's connection error when the RPC cannot be reached", async () => {
    respondTo(ThruputUiAction.PROBE_NETWORK, async () => {
      throw new ThruputRequestError(4900, "Could not reach this RPC");
    });
    mount(ROUTES.addNetwork);
    fireEvent.change(await screen.findByLabelText("Name"), {
      target: { value: "Down" },
    });
    fireEvent.change(screen.getByLabelText("RPC URL"), {
      target: { value: "https://down.example.com" },
    });
    fireEvent.click(screen.getByTestId("thruput-network-add"));
    expect(await screen.findByText("CONNECTION ERROR")).toBeInTheDocument();
    expect(screen.getByText("https://down.example.com")).toBeInTheDocument();
  });
});
