import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Icon, Notification } from "@stellar/design-system";

import { CopyValue } from "popup/components/CopyValue";
import { SlideupModal } from "popup/components/SlideupModal";
import { SheetLayout } from "popup/components/SheetLayout";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { openTab } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import type { ThruputNetworkId } from "thruput/networks";
import { ThruputUiAction, type ThruputBalance } from "thruput/types";

import {
  displayAddress,
  errorText,
  explorerLink,
  formatBalance,
} from "./helpers";

interface TokenSheetProps {
  network: ThruputNetworkId;
  account: ThruputAccount;
  token?: ThruputBalance;
  onClose: () => void;
  onRemoved: () => void;
}

export const TokenSheet = ({
  network,
  account,
  token,
  onClose,
  onRemoved,
}: TokenSheetProps) => {
  const { t } = useTranslation();
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const explorer = token && explorerLink(network, "address", token.address);

  const remove = async () => {
    if (!token) return;
    setIsBusy(true);
    setError("");
    try {
      await thruputRequest(ThruputUiAction.REMOVE_TOKEN, {
        account: account.address,
        token: token.address,
      });
      onRemoved();
      onClose();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <SlideupModal
      isModalOpen={!!token}
      setIsModalOpen={onClose}
      ariaLabel={token?.symbol ?? t("Token")}
    >
      <SheetLayout
        data-testid="ThruputTokenSheet"
        header={
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={token?.symbol}
            onClose={onClose}
          />
        }
        footer={
          token?.manual ? (
            <Button
              size="lg"
              variant="secondary"
              isFullWidth
              isRounded
              disabled={isBusy}
              onClick={remove}
            >
              {t("Stop tracking token")}
            </Button>
          ) : undefined
        }
      >
        {token ? (
          <div className="ThruputSheet">
            {error ? <Notification variant="error" title={error} /> : null}
            <div className="ThruputSheet__row">
              <span>{t("Balance")}</span>
              <span>{formatBalance(token.balance, token.decimals)}</span>
            </div>
            <div className="ThruputSheet__row">
              <span>{t("Contract")}</span>
              <CopyValue
                value={displayAddress(token.address)}
                displayValue={`${displayAddress(token.address).slice(0, 6)}…${displayAddress(token.address).slice(-6)}`}
              />
            </div>
            <div className="ThruputSheet__note">
              {t(
                "Token names and symbols are supplied by the contract and are not verified.",
              )}
            </div>
            {explorer ? (
              <Button
                size="md"
                variant="tertiary"
                icon={<Icon.LinkExternal01 />}
                iconPosition="right"
                onClick={() => openTab(explorer)}
              >
                {t("View on explorer")}
              </Button>
            ) : null}
          </div>
        ) : (
          <div />
        )}
      </SheetLayout>
    </SlideupModal>
  );
};
