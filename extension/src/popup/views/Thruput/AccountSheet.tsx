import React, { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Icon, Notification } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { SlideupModal } from "popup/components/SlideupModal";
import { SheetLayout } from "popup/components/SheetLayout";
import {
  SheetHeader,
  SheetHeaderAction,
  SheetHeaderLayout,
} from "popup/components/SheetHeader";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { ROUTES } from "popup/constants/routes";
import { loadThruputWallet } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { errorText, shortAddress } from "./helpers";

import "popup/components/account/AddWallet/styles.scss";

interface AccountSheetProps {
  wallet: ThruputState;
  account: ThruputAccount;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Selects the Thruput account, and adds one. The accounts use the same keys
 * as the Stellar wallets. As in Varial's sheet, Add wallet is a second body
 * of the same sheet.
 */
export const AccountSheet = ({
  wallet,
  account,
  isOpen,
  onClose,
}: AccountSheetProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [isAdding, setIsAdding] = useState(false);

  // Always open on the list.
  useEffect(() => {
    if (isOpen) setIsAdding(false);
  }, [isOpen]);

  const select = async (address: string) => {
    setError("");
    try {
      if (address !== account.address)
        await thruputRequest(ThruputUiAction.SELECT_ACCOUNT, {
          account: address,
        });
      await dispatch(loadThruputWallet());
      onClose();
    } catch (cause) {
      setError(errorText(t, cause));
    }
  };

  const addActions = [
    {
      icon: <Icon.PlusCircle />,
      title: t("Create a new wallet"),
      description: t("Create a wallet from your seed phrase"),
      link: ROUTES.addAccount,
    },
    {
      icon: <Icon.Download01 />,
      title: t("Import a Thruput prototype account"),
      description: t("Add an account from an older Thruput prototype wallet"),
      link: ROUTES.thruputImport,
    },
  ];

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Wallets")}
    >
      {isAdding ? (
        <SheetLayout
          data-testid="ThruputAccountSheet"
          header={
            <SheetHeader
              layout={SheetHeaderLayout.Centered}
              title={t("Add wallet")}
              leading={
                <SheetHeaderAction
                  onClick={() => setIsAdding(false)}
                  aria-label={t("Back")}
                >
                  <Icon.ArrowLeft />
                </SheetHeaderAction>
              }
              onClose={onClose}
            />
          }
        >
          <div className="AddWallet">
            {addActions.map((action) => (
              <Link
                className="AddWallet__row"
                key={action.link}
                to={action.link}
              >
                <div className="AddWallet__row__icon">{action.icon}</div>
                <div className="AddWallet__row__title">{action.title}</div>
                <div className="AddWallet__row__description">
                  {action.description}
                </div>
              </Link>
            ))}
          </div>
        </SheetLayout>
      ) : (
        <SheetLayout
          data-testid="ThruputAccountSheet"
          header={
            <SheetHeader
              layout={SheetHeaderLayout.Centered}
              title={t("Wallets")}
              leading={
                <SheetHeaderAction
                  onClick={() => navigateTo(ROUTES.settings, navigate)}
                  aria-label={t("Settings")}
                  data-testid="account-sheet-settings"
                >
                  <Icon.Settings02 />
                </SheetHeaderAction>
              }
              onClose={onClose}
            />
          }
          footer={
            <Button
              size="lg"
              variant="secondary"
              isFullWidth
              isRounded
              data-testid="thruput-add-wallet"
              onClick={() => setIsAdding(true)}
            >
              {t("Add wallet")}
            </Button>
          }
        >
          <div className="ThruputAccountSheet">
            {error ? <Notification variant="error" title={error} /> : null}
            {wallet.accounts.map((item) => (
              <button
                type="button"
                key={item.address}
                className="ThruputAccountSheet__row"
                aria-current={item.address === account.address}
                onClick={() => select(item.address)}
              >
                <div className="ThruputAccountSheet__identicon">
                  <IdenticonImg publicKey={item.stellarPublicKey} />
                </div>
                <div className="ThruputAccountSheet__text">
                  <div className="ThruputAccountSheet__name">{item.name}</div>
                  <div className="ThruputAccountSheet__address">
                    {shortAddress(item.address)}
                  </div>
                </div>
                {item.address === account.address ? <Icon.Check /> : null}
              </button>
            ))}
          </div>
        </SheetLayout>
      )}
    </SlideupModal>
  );
};
