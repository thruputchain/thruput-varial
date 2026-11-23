import React from "react";
import { useTranslation } from "react-i18next";
import { QRCodeSVG } from "qrcode.react";

import { View } from "popup/basics/layout/View";
import { CopyValue } from "popup/components/CopyValue";
import { SubviewHeader } from "popup/components/SubviewHeader";
import type { ThruputAccount } from "thruput/accounts";
import type { ThruputState } from "thruput/types";

import { displayAddress, networkLabel } from "./helpers";

export const ThruputReceive = ({
  wallet,
  account,
}: {
  wallet: ThruputState;
  account: ThruputAccount;
}) => {
  const { t } = useTranslation();
  const address = displayAddress(account.address);

  return (
    <>
      <SubviewHeader title={t("Receive")} />
      <View.Content>
        <div className="ThruputReceive">
          <div className="ThruputReceive__name">{account.name}</div>
          <div className="ThruputReceive__network">
            {networkLabel(t, wallet.network, wallet.customNetworks)}
          </div>
          <div className="ThruputReceive__qr" data-testid="thruput-receive-qr">
            <QRCodeSVG
              value={address}
              size={176}
              marginSize={2}
              role="img"
              aria-label={t("Thruput address QR code")}
            />
          </div>
          <div
            className="ThruputReceive__address"
            data-testid="thruput-address"
          >
            {address}
          </div>
          <CopyValue value={address} displayValue={t("Copy address")} />
          <div className="ThruputReceive__note">
            {t(
              "This QR code contains only your Thruput address. Select the same network in the sending wallet.",
            )}
          </div>
          <div className="ThruputReceive__note">
            {t("Experimental network. Test tokens have no monetary value.")}
          </div>
        </div>
      </View.Content>
    </>
  );
};
