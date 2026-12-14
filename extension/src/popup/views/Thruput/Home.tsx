import React, { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, Icon, NavButton, Notification } from "@stellar/design-system";

import { ActionStatus } from "@shared/api/types";
import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { AccountChip } from "popup/components/account/AccountChip";
import { HomeEmptyState } from "popup/components/account/HomeEmptyState";
import { InlineAddButton } from "popup/components/account/InlineAddButton";
import { Shimmer } from "popup/components/Shimmer";
import {
  ScreenReaderOnly,
  Sheet,
  SheetContent,
  SheetTitle,
} from "popup/basics/shadcn/Sheet";
import { ROUTES } from "popup/constants/routes";
import {
  loadThruputBalances,
  loadThruputWallet,
  thruputBalancesSelector,
} from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { HOG_TOKEN } from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { AccountSheet } from "./AccountSheet";
import { ConnectedAppsSheet } from "./ConnectedAppsSheet";
import { ThruputModePill } from "./ModePill";
import { NetworkResetNotice } from "./NetworkResetNotice";
import { ThruputTokenRow } from "./TokenRow";
import { ThruputTokenDetail } from "./TokenDetail";

import "popup/components/account/AccountAssets/styles.scss";
import {
  errorText,
  formatBalance,
  NETWORK_CHANGED_CODE,
  networkLabel,
  tokenBadge,
  tokenLabel,
} from "./helpers";

import "popup/components/account/AccountHeader/styles.scss";
import "popup/components/account/AccountTabs/styles.scss";

interface HomeProps {
  wallet: ThruputState;
  account: ThruputAccount;
}

export const ThruputHome = ({ wallet, account }: HomeProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { balances, status, error } = useSelector(thruputBalancesSelector);
  const [isAccountSheetOpen, setIsAccountSheetOpen] = useState(false);
  const [isConnectedAppsOpen, setIsConnectedAppsOpen] = useState(false);
  const location = useLocation();
  // The token whose details are open. Send returns here with
  // ?token_detail=<address>, as Varial's Send returns to asset details.
  const [selectedAddress, setSelectedAddress] = useState(
    () => new URLSearchParams(location.search).get("token_detail") ?? "",
  );
  const selectedToken = balances?.find(
    (token) => token.address === selectedAddress,
  );
  const closeTokenDetail = () => {
    setSelectedAddress("");
    if (new URLSearchParams(location.search).has("token_detail"))
      navigate({ pathname: location.pathname, search: "" }, { replace: true });
  };
  const [isFunding, setIsFunding] = useState(false);
  const [notice, setNotice] = useState<{ isError: boolean; text: string }>();

  const reloadBalances = () => dispatch(loadThruputBalances(account.address));

  useEffect(() => {
    dispatch(loadThruputBalances(account.address));
  }, [dispatch, account.address, wallet.networkHash]);

  // Balances can change in another app while the wallet is in the background.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible")
        dispatch(loadThruputBalances(account.address));
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [dispatch, account.address]);

  const fund = async () => {
    setIsFunding(true);
    setNotice(undefined);
    try {
      await thruputRequest(ThruputUiAction.AIRDROP, {
        account: account.address,
      });
      await reloadBalances();
    } catch (cause) {
      setNotice({ isError: true, text: errorText(t, cause) });
    } finally {
      setIsFunding(false);
    }
  };

  const hog = balances?.find((token) => token.address === HOG_TOKEN.address);
  // As Varial does for an unfunded Stellar account, an account with no native
  // tokens sees a funding card instead of its token list.
  const isUnfunded = hog?.balance === "0";
  const isNetworkReset =
    status === ActionStatus.ERROR &&
    (error as { code?: number })?.code === NETWORK_CHANGED_CODE;

  return (
    <>
      <View.AppHeader
        isAccountHeader
        leftContent={
          <AccountChip
            accountName={account.name}
            publicKey={account.stellarPublicKey}
            onClick={() => setIsAccountSheetOpen(true)}
          />
        }
        rightContent={
          <div className="AccountHeader__icon-btns">
            <ThruputModePill />
            <NavButton
              title={t("Account details")}
              id="thruput-nav-btn-receive"
              icon={<Icon.QrCode02 />}
              onClick={() => navigateTo(ROUTES.thruputReceive, navigate)}
            />
            <NavButton
              title={t("Connected apps")}
              id="thruput-nav-btn-connected-apps"
              icon={<Icon.NotificationBox />}
              onClick={() => setIsConnectedAppsOpen(true)}
            />
          </div>
        }
      />
      <View.Inset hasVerticalBorder additionalClassName="AccountHeader__hero">
        <div className="AccountHeader__account-info" data-testid="thruput-home">
          <div
            className="AccountHeader__total-usd-balance"
            data-testid="account-view-total-balance"
          >
            {status === ActionStatus.PENDING && !balances ? (
              <Shimmer width="8rem" height="2.5rem" />
            ) : (
              formatBalance(hog?.balance, HOG_TOKEN.decimals)
            )}
          </div>
          <div className="AccountHeader__actions">
            <NavLink
              to={ROUTES.thruputReceive}
              className="AccountHeader__actions__column"
              data-testid="thruput-receive"
            >
              <Icon.Plus />
              <span>{t("Add")}</span>
            </NavLink>
            <NavLink
              to={ROUTES.thruputSend}
              className="AccountHeader__actions__column"
              data-testid="thruput-send"
            >
              <Icon.ArrowUp />
              <span>{t("Send")}</span>
            </NavLink>
            <button
              type="button"
              className="AccountHeader__actions__column ThruputHome__action"
              disabled
              aria-describedby="thruput-swap-soon"
              data-testid="thruput-swap"
            >
              <Icon.RefreshCw02 />
              <span>{t("Swap")}</span>
              <span id="thruput-swap-soon" className="ThruputHome__soon">
                {t("Soon")}
              </span>
            </button>
          </div>
        </div>
        <div className="AccountTabs">
          <div className="AccountTabs__tabs">
            <div
              className="AccountTabs__tab-item AccountTabs__tab-item--active"
              data-testid="thruput-tab-tokens"
            >
              {t("Tokens")}
            </div>
            {/* Collectibles are not available on Thruput yet. */}
            <div
              className="AccountTabs__tab-item ThruputHome__tab--disabled"
              aria-disabled="true"
              title={t("Soon")}
              data-testid="thruput-tab-collectibles"
            >
              {t("Collectibles")}
            </div>
          </div>
        </div>
      </View.Inset>
      <View.Content hasNoTopPadding>
        <div className="ThruputHome">
          {isNetworkReset ? (
            <NetworkResetNotice
              networkName={networkLabel(
                t,
                wallet.network,
                wallet.customNetworks,
              )}
              onReset={async () => {
                await dispatch(loadThruputWallet());
              }}
            />
          ) : null}
          {notice ? (
            <Notification
              variant={notice.isError ? "error" : "success"}
              title={notice.text}
            />
          ) : null}
          {status === ActionStatus.ERROR && !isNetworkReset ? (
            <div data-testid="thruput-balances-error">
              <Notification variant="error" title={errorText(t, error)}>
                <Button size="sm" variant="tertiary" onClick={reloadBalances}>
                  {t("Try again")}
                </Button>
              </Notification>
            </div>
          ) : null}
          {isUnfunded ? (
            <HomeEmptyState
              title={t("Fund your account")}
              description={t("Get test tokens to get started")}
              data-testid="thruput-not-funded"
            >
              <Button
                variant="secondary"
                size="lg"
                isRounded
                isLoading={isFunding}
                disabled={isFunding}
                onClick={fund}
                data-testid="thruput-fund"
              >
                {t("Fund account")}
              </Button>
            </HomeEmptyState>
          ) : (
            <>
              <div className="ThruputHome__tokens" data-testid="thruput-tokens">
                {!balances && status !== ActionStatus.ERROR
                  ? [0, 1].map((key) => (
                      <div className="ThruputHome__loading-row" key={key}>
                        <Shimmer width="100%" height="2.5rem" />
                      </div>
                    ))
                  : balances?.map((token) => (
                      <ThruputTokenRow
                        key={token.address}
                        name={tokenLabel(t, token)}
                        badge={tokenBadge(token)}
                        isNative={token.address === HOG_TOKEN.address}
                        amount={
                          token.error
                            ? t("Unavailable")
                            : formatBalance(token.balance, token.decimals)
                        }
                        onClick={() => setSelectedAddress(token.address)}
                      />
                    ))}
              </div>
              <InlineAddButton
                label={t("Add token")}
                route={ROUTES.thruputAddToken}
                data-testid="thruput-add-token"
              />
            </>
          )}
        </div>
      </View.Content>
      <AccountSheet
        wallet={wallet}
        account={account}
        isOpen={isAccountSheetOpen}
        onClose={() => setIsAccountSheetOpen(false)}
      />
      <ConnectedAppsSheet
        sites={wallet.sites}
        isOpen={isConnectedAppsOpen}
        onClose={() => setIsConnectedAppsOpen(false)}
      />
      <Sheet
        open={!!selectedToken}
        onOpenChange={(open) => {
          if (!open) closeTokenDetail();
        }}
      >
        <SheetContent
          onOpenAutoFocus={(event) => event.preventDefault()}
          aria-describedby={undefined}
          side="bottom"
          className="AccountAssets__asset-detail__wrapper"
        >
          <ScreenReaderOnly>
            <SheetTitle>
              {selectedToken ? tokenLabel(t, selectedToken) : ""}
            </SheetTitle>
          </ScreenReaderOnly>
          {selectedToken ? (
            <ThruputTokenDetail
              wallet={wallet}
              account={account}
              token={selectedToken}
              onClose={closeTokenDetail}
              onRemoved={reloadBalances}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
};
