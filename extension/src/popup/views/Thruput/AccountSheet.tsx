import React, { useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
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

interface AccountSheetProps {
  wallet: ThruputState;
  account: ThruputAccount;
  isOpen: boolean;
  onClose: () => void;
}

/** Selects the Thruput account. The same keys as the Stellar wallets. */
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

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Wallets")}
    >
      <SheetLayout
        data-testid="ThruputAccountSheet"
        header={
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={t("Wallets")}
            leading={
              <SheetHeaderAction
                onClick={() => navigateTo(ROUTES.thruputSettings, navigate)}
                aria-label={t("Thruput settings")}
                data-testid="thruput-account-sheet-settings"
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
            onClick={() => navigateTo(ROUTES.addAccount, navigate)}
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
    </SlideupModal>
  );
};
