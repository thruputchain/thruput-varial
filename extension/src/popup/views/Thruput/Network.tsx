import React, { useState } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, Notification, Select } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { loadThruputWallet } from "popup/ducks/thruput";
import { thruputRequest } from "popup/helpers/thruput";
import { IS_LOCALNET_AVAILABLE, ThruputNetwork } from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { AddNetworkSheet } from "./AddNetworkSheet";
import { errorText, networkLabel } from "./helpers";

import "popup/components/manageNetwork/NetworkSettings/styles.scss";

const BUILT_IN_NETWORKS = [
  ThruputNetwork.FUTURENET,
  ...(IS_LOCALNET_AVAILABLE ? [ThruputNetwork.LOCALNET] : []),
];

/**
 * Settings → Network in Thruput mode: the Thruput networks, with the layout
 * of Varial's network page.
 */
export const ThruputNetworkSettings = ({
  wallet,
}: {
  wallet: ThruputState;
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [isAddingNetwork, setIsAddingNetwork] = useState(false);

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

  return (
    <>
      <SubviewHeader title={t("Network")} />
      <View.Content hasNoTopPadding>
        <div className="NetworkSettings ThruputNetwork">
          {error ? <Notification variant="error" title={error} /> : null}
          <Select
            id="thruput-network"
            data-testid="thruput-network-select"
            fieldSize="md"
            label={t("Current Network")}
            value={wallet.network}
            disabled={isBusy}
            onChange={(event) => {
              const network = event.target.value;
              void run(() =>
                thruputRequest(ThruputUiAction.NETWORK, { network }),
              );
            }}
          >
            {BUILT_IN_NETWORKS.map((network) => (
              <option key={network} value={network}>
                {networkLabel(t, network)}
              </option>
            ))}
            {wallet.customNetworks.map((network) => (
              <option key={network.id} value={network.id}>
                {network.name}
              </option>
            ))}
          </Select>
          <dl className="ThruputDetails">
            <dt>{t("Network identity")}</dt>
            <dd data-testid="thruput-network-hash">{wallet.networkHash}</dd>
          </dl>
          {wallet.customNetworks.length ? (
            <>
              <div className="NetworkSettings__header">
                {t("Custom networks")}
              </div>
              <div className="ThruputNetwork__list">
                {wallet.customNetworks.map((network) => (
                  <div className="ThruputNetwork__row" key={network.id}>
                    <div className="ThruputNetwork__text">
                      <div className="NetworkSettings__name">
                        {network.name}
                      </div>
                      <div className="ThruputNetwork__url">
                        {network.rpcUrl}
                      </div>
                    </div>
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
              </div>
            </>
          ) : null}
        </div>
      </View.Content>
      <View.Footer>
        <Button
          size="lg"
          isFullWidth
          isRounded
          variant="secondary"
          onClick={() => setIsAddingNetwork(true)}
        >
          {t("Add custom network")}
        </Button>
      </View.Footer>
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
