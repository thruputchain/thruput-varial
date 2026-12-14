import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { QRCodeSVG } from "qrcode.react";
import { Button, Icon, Notification } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { showToast } from "popup/basics/shadcn/Toast";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { useEscapeToClose } from "popup/helpers/hooks/useEscapeToClose";
import type { ThruputAccount } from "thruput/accounts";

import { displayAddress, shortAddress } from "./helpers";

import "popup/views/ViewPublicKey/styles.scss";

/**
 * The account's address as a QR code, with a button that copies it. It has
 * the markup and styles of Varial's ViewPublicKey, which shows the Stellar
 * address, so the screen looks the same in both modes.
 */
export const ThruputReceive = ({ account }: { account: ThruputAccount }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const address = displayAddress(account.address);

  // Esc goes back like the X does, rather than closing the popup.
  useEscapeToClose(() => navigate(-1));

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      showToast(() => (
        <Notification
          variant="success"
          title={t("Address {{address}} copied!", {
            address: shortAddress(account.address),
          })}
        />
      ));
    } catch {
      showToast(() => (
        <Notification
          variant="error"
          title={t("Couldn’t copy your wallet address")}
        />
      ));
    }
  };

  return (
    <>
      <View.AppHeader hasBackButton customBackIcon={<Icon.X />} />
      <View.Content>
        <div className="ViewPublicKey__content">
          <div className="ViewPublicKey__account">
            <div className="ViewPublicKey__account__identicon">
              <IdenticonImg publicKey={account.stellarPublicKey} />
            </div>
            <div className="ViewPublicKey__account__text">
              <div
                className="ViewPublicKey__account__name"
                data-testid="thruput-receive-account-name"
              >
                {account.name}
              </div>
              <div
                className="ViewPublicKey__account__address"
                data-testid="thruput-receive-address"
              >
                {shortAddress(account.address)}
              </div>
            </div>
          </div>

          <div
            className="ViewPublicKey__qr-code"
            data-testid="thruput-receive-qr"
          >
            <QRCodeSVG
              value={address}
              style={{
                width: "10rem",
                height: "10rem",
              }}
            />
          </div>

          <div className="ViewPublicKey__network-chip">
            <span className="ThruputReceive__chip-badge" aria-hidden="true">
              T
            </span>
            <span>{t("Thruput")}</span>
          </div>
        </div>
      </View.Content>
      <View.Footer>
        <div className="ViewPublicKey__footer">
          <div className="ViewPublicKey__footer__caption">
            {t("This address supports Thruput network.")}
          </div>
          <Button
            size="lg"
            variant="secondary"
            isFullWidth
            isRounded
            icon={<Icon.Copy01 />}
            iconPosition="left"
            onClick={copyAddress}
            data-testid="thruput-receive-copy"
          >
            {t("Copy wallet address")}
          </Button>
        </div>
      </View.Footer>
    </>
  );
};
