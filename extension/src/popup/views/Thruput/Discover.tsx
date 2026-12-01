import React from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { openTab } from "popup/helpers/navigate";
import { ThruputNetwork } from "thruput/networks";
import type { ThruputState } from "thruput/types";

const EXAMPLES_URL = "https://examples.thruput.network";

/** The faucet and example apps that work with this wallet on Futurenet. */
const APPS = [
  {
    id: "faucet",
    url: "https://faucet.thruput.network/",
    name: "Faucet",
    icon: <Icon.Droplets01 />,
  },
  ...[
    { id: "swap", name: "Swap", icon: <Icon.RefreshCw02 /> },
    { id: "launchpad", name: "Launchpad", icon: <Icon.Rocket01 /> },
    { id: "voting", name: "Voting", icon: <Icon.CheckCircle /> },
    { id: "airdrop", name: "Airdrop", icon: <Icon.Gift01 /> },
    { id: "counter", name: "Counter", icon: <Icon.PlusCircle /> },
  ].map((app) => ({ ...app, url: `${EXAMPLES_URL}/${app.id}/` })),
];

export const ThruputDiscover = ({ wallet }: { wallet: ThruputState }) => {
  const { t } = useTranslation();
  const descriptions: Record<string, string> = {
    faucet: t("Get Futurenet test tokens."),
    swap: t("Swap Futurenet test tokens."),
    launchpad: t("Create and launch tokens."),
    voting: t("Vote on proposals on chain."),
    airdrop: t("Claim test token airdrops."),
    counter: t("Update a shared on-chain counter."),
  };

  return (
    <>
      <View.AppHeader pageTitle={t("Discover")} />
      <View.Content hasNoTopPadding>
        <div className="ThruputDiscover">
          {wallet.network === ThruputNetwork.FUTURENET ? (
            APPS.map((app) => (
              <button
                type="button"
                key={app.id}
                className="ThruputDiscover__app"
                onClick={() => openTab(app.url)}
              >
                <span className="ThruputDiscover__icon">{app.icon}</span>
                <span className="ThruputDiscover__text">
                  <span className="ThruputDiscover__name">{app.name}</span>
                  <span className="ThruputDiscover__description">
                    {descriptions[app.id]}
                  </span>
                </span>
                <Icon.LinkExternal01 />
              </button>
            ))
          ) : (
            <div className="ThruputDiscover__note">
              {t("Example apps are available on Thruput Futurenet.")}
            </div>
          )}
        </div>
      </View.Content>
    </>
  );
};
