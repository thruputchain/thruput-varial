import React from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { openTab } from "popup/helpers/navigate";
import { ThruputNetwork } from "thruput/networks";
import type { ThruputState } from "thruput/types";

const EXAMPLES_URL = "https://examples.thruput.network";

/** Example apps that work with this wallet on Futurenet. */
const APPS = [
  { path: "swap", name: "Swap", icon: <Icon.RefreshCw02 /> },
  { path: "launchpad", name: "Launchpad", icon: <Icon.Rocket01 /> },
  { path: "voting", name: "Voting", icon: <Icon.CheckCircle /> },
  { path: "airdrop", name: "Airdrop", icon: <Icon.Gift01 /> },
  { path: "counter", name: "Counter", icon: <Icon.PlusCircle /> },
];

export const ThruputDiscover = ({ wallet }: { wallet: ThruputState }) => {
  const { t } = useTranslation();
  const descriptions: Record<string, string> = {
    swap: t("Swap Futurenet test tokens."),
    launchpad: t("Create and trade your own test token."),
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
                key={app.path}
                className="ThruputDiscover__app"
                onClick={() => openTab(`${EXAMPLES_URL}/${app.path}/`)}
              >
                <span className="ThruputDiscover__icon">{app.icon}</span>
                <span className="ThruputDiscover__text">
                  <span className="ThruputDiscover__name">{app.name}</span>
                  <span className="ThruputDiscover__description">
                    {descriptions[app.path]}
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
