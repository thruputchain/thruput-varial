import React, { useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Notification, Select } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { ROUTES } from "popup/constants/routes";
import { loadThruputWallet } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { IS_LOCALNET_AVAILABLE, ThruputNetwork } from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { AddNetworkSheet } from "./AddNetworkSheet";
import { ImportAccount } from "./ImportAccount";
import { errorText, networkLabel } from "./helpers";

// A dropdown value that opens the custom network sheet.
const ADD_NETWORK_OPTION = "add-network";

export const ThruputSettings = ({
  wallet,
  account,
}: {
  wallet: ThruputState;
  account: ThruputAccount;
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setError("");
    try {
      await action();
      await dispatch(loadThruputWallet());
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  const [isAddingNetwork, setIsAddingNetwork] = useState(false);
  const builtInNetworks = [
    ThruputNetwork.FUTURENET,
    ...(IS_LOCALNET_AVAILABLE ? [ThruputNetwork.LOCALNET] : []),
  ];

  return (
    <>
      <SubviewHeader title={t("Thruput settings")} />
      <View.Content>
        <div className="ThruputSettings">
          {error ? <Notification variant="error" title={error} /> : null}

          <section className="ThruputSettings__group">
            <Select
              id="thruput-network"
              fieldSize="md"
              label={t("Network")}
              value={wallet.network}
              disabled={isBusy}
              onChange={(event) => {
                const network = event.target.value;
                if (network === ADD_NETWORK_OPTION) {
                  setIsAddingNetwork(true);
                  return;
                }
                void run(() =>
                  thruputRequest(ThruputUiAction.NETWORK, { network }),
                );
              }}
            >
              {builtInNetworks.map((network) => (
                <option key={network} value={network}>
                  {networkLabel(t, network)}
                </option>
              ))}
              {wallet.customNetworks.map((network) => (
                <option key={network.id} value={network.id}>
                  {network.name}
                </option>
              ))}
              <option value={ADD_NETWORK_OPTION}>{t("Custom network…")}</option>
            </Select>
            {wallet.customNetworks.map((network) => (
              <div className="ThruputSettings__row" key={network.id}>
                <span className="ThruputSettings__network">
                  <span>{network.name}</span>
                  <span className="ThruputSettings__origin">
                    {network.rpcUrl}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={isBusy}
                  onClick={() =>
                    run(() =>
                      thruputRequest(ThruputUiAction.REMOVE_NETWORK, {
                        network: network.id,
                      }),
                    )
                  }
                >
                  {t("Remove")}
                </Button>
              </div>
            ))}
          </section>

          <section className="ThruputSettings__group">
            <h2 className="ThruputSettings__title">{t("Connected apps")}</h2>
            {wallet.sites.length ? (
              wallet.sites.map((origin) => (
                <div className="ThruputSettings__row" key={origin}>
                  <span className="ThruputSettings__origin">{origin}</span>
                  <Button
                    size="sm"
                    variant="tertiary"
                    disabled={isBusy}
                    onClick={() =>
                      run(() =>
                        thruputRequest(ThruputUiAction.REVOKE, { origin }),
                      )
                    }
                  >
                    {t("Disconnect")}
                  </Button>
                </div>
              ))
            ) : (
              <div className="ThruputSettings__note">
                {t("No connected Thruput apps.")}
              </div>
            )}
          </section>

          <section className="ThruputSettings__group">
            <h2 className="ThruputSettings__title">{t("Accounts")}</h2>
            <Button
              size="md"
              variant="secondary"
              isRounded
              onClick={() => navigateTo(ROUTES.addAccount, navigate)}
            >
              {t("Add wallet")}
            </Button>
            <ImportAccount />
          </section>

          <details className="ThruputSettings__group">
            <summary>{t("Technical account details")}</summary>
            <dl className="ThruputSettings__details">
              <dt>{t("Network identity")}</dt>
              <dd>{wallet.networkHash}</dd>
              {account.importSource ? (
                <>
                  <dt>{t("Imported account")}</dt>
                  <dd>
                    {account.importSource.derivationPath ||
                      t("Raw private-key seed")}
                  </dd>
                </>
              ) : null}
            </dl>
          </details>

          <Button
            size="md"
            variant="tertiary"
            onClick={() => navigateTo(ROUTES.settings, navigate)}
          >
            {t("Wallet settings")}
          </Button>
        </div>
      </View.Content>
      <AddNetworkSheet
        isOpen={isAddingNetwork}
        onClose={() => setIsAddingNetwork(false)}
        onAdded={async () => {
          await dispatch(loadThruputWallet());
        }}
      />
    </>
  );
};
