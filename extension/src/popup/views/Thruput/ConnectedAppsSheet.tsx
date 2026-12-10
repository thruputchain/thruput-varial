import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Icon, Notification } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { RemoveButton } from "popup/basics/buttons/RemoveButton";
import { showToast } from "popup/basics/shadcn/Toast";
import { PunycodedDomain } from "popup/components/PunycodedDomain";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { ROUTES } from "popup/constants/routes";
import { loadThruputWallet } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

import { siteHost } from "./helpers";

import "popup/components/account/ConnectedAppsSheet/styles.scss";

interface ConnectedAppsSheetProps {
  /** The origins that are connected on the current Thruput network. */
  sites: string[];
  isOpen: boolean;
  onClose: () => void;
}

/**
 * The apps connected to Thruput on the current network. It has the layout of
 * Varial's connected apps sheet, which lists the Stellar apps.
 */
export const ConnectedAppsSheet = ({
  sites,
  isOpen,
  onClose,
}: ConnectedAppsSheetProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();

  // An app can connect while the popup is open.
  useEffect(() => {
    if (isOpen) dispatch(loadThruputWallet());
  }, [dispatch, isOpen]);

  const notify = (variant: "success" | "error", title: string) => {
    showToast(() => <Notification variant={variant} title={title} />);
  };

  /** Disconnects the origins. Returns false if one of them is still connected. */
  const disconnect = async (origins: string[]) => {
    let isComplete = true;
    // One at a time: each request rewrites the saved connections.
    for (const origin of origins) {
      try {
        await thruputRequest(ThruputUiAction.REVOKE, { origin });
      } catch {
        isComplete = false;
      }
    }
    await dispatch(loadThruputWallet());
    return isComplete;
  };

  const remove = async (origin: string) => {
    const appName = siteHost(origin);
    if (await disconnect([origin]))
      notify("success", t("{{appName}} disconnected", { appName }));
    else notify("error", t("Couldn’t disconnect {{appName}}", { appName }));
  };

  const removeAll = async () => {
    if (await disconnect(sites)) notify("success", t("All apps disconnected"));
    else notify("error", t("Couldn’t disconnect all apps"));
  };

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Connected apps")}
    >
      <SheetLayout
        data-testid="ThruputConnectedAppsSheet"
        header={
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={t("Connected apps")}
            onClose={onClose}
          />
        }
        footer={
          sites.length ? (
            <Button
              size="lg"
              variant="error"
              isFullWidth
              isRounded
              onClick={removeAll}
              data-testid="thruput-disconnect-all"
            >
              {t("Disconnect all")}
            </Button>
          ) : undefined
        }
      >
        {sites.length ? (
          <div className="ConnectedAppsSheet__list">
            {sites.map((origin) => (
              <div className="ConnectedAppsSheet__row" key={origin}>
                <PunycodedDomain domain={siteHost(origin)} isRow />
                <RemoveButton onClick={() => remove(origin)} />
              </div>
            ))}
          </div>
        ) : (
          <div
            className="ConnectedAppsSheet__empty"
            data-testid="thruput-connected-apps-empty"
          >
            <div className="ConnectedAppsSheet__empty__badge">
              <Icon.NotificationBox />
            </div>
            <div className="ConnectedAppsSheet__empty__title">
              {t("Nothing connected yet")}
            </div>
            <div className="ConnectedAppsSheet__empty__subtitle">
              {t("Discover apps and connect your first one.")}
            </div>
            <Button
              size="lg"
              variant="secondary"
              isRounded
              onClick={() => navigateTo(ROUTES.thruputDiscover, navigate)}
            >
              {t("Go to Discover")}
            </Button>
          </div>
        )}
      </SheetLayout>
    </SlideupModal>
  );
};
