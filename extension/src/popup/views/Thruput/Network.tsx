import React, { useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Notification, Select } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { ListNavLink, ListNavLinkWrapper } from "popup/basics/ListNavLink";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { NetworkIcon } from "popup/components/manageNetwork/NetworkIcon";
import { ROUTES } from "popup/constants/routes";
import { loadThruputWallet } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import {
  IS_LOCALNET_AVAILABLE,
  ThruputNetwork,
  type ThruputNetworkId,
} from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { ChainSelector } from "./ChainSelector";
import { errorText, networkLabel } from "./helpers";
import { NETWORK_SEARCH_PARAM } from "./NetworkForm";

import "popup/components/manageNetwork/NetworkSettings/styles.scss";

const BUILT_IN_NETWORKS: ThruputNetworkId[] = [
  ThruputNetwork.FUTURENET,
  ...(IS_LOCALNET_AVAILABLE ? [ThruputNetwork.LOCALNET] : []),
];

/**
 * Settings → Network in Thruput mode: Varial's network page with the Thruput
 * networks. Each network opens its details.
 */
export const ThruputNetworkSettings = ({
  wallet,
}: {
  wallet: ThruputState;
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const networks = [
    ...BUILT_IN_NETWORKS,
    ...wallet.customNetworks.map((network) => network.id),
  ].map((id) => ({ id, name: networkLabel(t, id, wallet.customNetworks) }));

  const select = async (network: string) => {
    setIsBusy(true);
    setError("");
    try {
      await thruputRequest(ThruputUiAction.NETWORK, { network });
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
        <div className="NetworkSettings">
          <ChainSelector disabled={isBusy} />
          {error ? <Notification variant="error" title={error} /> : null}
          <Select
            id="thruput-network"
            data-testid="thruput-network-select"
            fieldSize="md"
            label={t("Current Network")}
            className="NetworkSettings__select"
            value={wallet.network}
            disabled={isBusy}
            onChange={(event) => void select(event.target.value)}
          >
            {networks.map((network) => (
              <option key={network.id} value={network.id}>
                {network.name}
              </option>
            ))}
          </Select>
          <div className="NetworkSettings__header">{t("Network settings")}</div>
          <ListNavLinkWrapper>
            {networks.map((network, index) => (
              <ListNavLink
                key={network.id}
                href={ROUTES.editNetwork}
                searchParams={`?${NETWORK_SEARCH_PARAM}=${encodeURIComponent(network.id)}`}
                dataTestId="thruput-network-row"
              >
                <div className="NetworkSettings__name">
                  <NetworkIcon index={index} />
                  <div>{network.name}</div>
                </div>
              </ListNavLink>
            ))}
          </ListNavLinkWrapper>
        </div>
      </View.Content>
      <View.Footer>
        <Button
          size="lg"
          isFullWidth
          isRounded
          variant="secondary"
          onClick={() => navigateTo(ROUTES.addNetwork, navigate)}
        >
          {t("Add custom network")}
        </Button>
      </View.Footer>
    </>
  );
};
