import React from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Notification } from "@stellar/design-system";

import { ActionStatus } from "@shared/api/types";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { View } from "popup/basics/layout/View";
import { Loading } from "popup/components/Loading";
import { HomeEmptyState } from "popup/components/account/HomeEmptyState";
import { ROUTES } from "popup/constants/routes";
import { navigateTo } from "popup/helpers/navigate";
import type { ThruputAccount } from "thruput/accounts";
import type { ThruputState } from "thruput/types";

import { ThruputModePill } from "./ModePill";
import { useThruputWallet } from "./useThruputWallet";

interface GateProps {
  children: (props: {
    wallet: ThruputState;
    account: ThruputAccount;
  }) => React.ReactNode;
}

/**
 * Shows a Thruput screen only when the wallet exists, is unlocked and has a
 * software account. Otherwise it sends the user to the right place.
 */
export const ThruputGate = ({ children }: GateProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    wallet,
    walletStatus,
    isFresh,
    account,
    applicationState,
    hasBootstrapError,
    retry,
  } = useThruputWallet();

  if (applicationState === APPLICATION_STATE.APPLICATION_STARTED) {
    return <Navigate to={ROUTES.welcome} replace />;
  }
  if (
    applicationState === APPLICATION_STATE.PASSWORD_CREATED ||
    applicationState === APPLICATION_STATE.MNEMONIC_PHRASE_FAILED
  ) {
    return (
      <Navigate
        to={`${ROUTES.accountCreator}?isRestartingOnboarding=true`}
        replace
      />
    );
  }
  if (wallet?.locked && !isFresh) return <Loading />;
  if (applicationState && wallet?.locked) {
    return (
      <Navigate
        to={`${ROUTES.unlockAccount}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }
  if (walletStatus === ActionStatus.ERROR || hasBootstrapError) {
    return (
      <>
        <View.AppHeader
          pageTitle={t("Thruput")}
          rightContent={<ThruputModePill />}
        />
        <View.Content>
          <Notification
            variant="error"
            title={t("Thruput wallet data could not be loaded.")}
          >
            <Button size="sm" variant="tertiary" onClick={retry}>
              {t("Try again")}
            </Button>
          </Notification>
        </View.Content>
      </>
    );
  }
  if (!wallet || !applicationState) return <Loading />;
  if (!account) {
    return (
      <>
        <View.AppHeader
          pageTitle={t("Thruput")}
          rightContent={<ThruputModePill />}
        />
        <View.Content>
          <HomeEmptyState
            title={t("Add a software account")}
            description={t(
              "Thruput uses your software account keys. Hardware signing is not supported yet.",
            )}
          >
            <Button
              variant="secondary"
              size="lg"
              isRounded
              onClick={() => navigateTo(ROUTES.addAccount, navigate)}
            >
              {t("Add wallet")}
            </Button>
          </HomeEmptyState>
        </View.Content>
      </>
    );
  }
  return <>{children({ wallet, account })}</>;
};
