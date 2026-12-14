import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon, Notification, Text } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { openTab } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { ThruputNetwork } from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { activateOnKey, errorText } from "./helpers";

import "popup/views/Discover/components/DiscoverHome/styles.scss";
import "popup/views/Discover/components/DiscoverSection/styles.scss";
import "popup/views/Discover/components/ProtocolRow/styles.scss";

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

export const ThruputDiscover = ({
  wallet,
  account,
}: {
  wallet: ThruputState;
  account: ThruputAccount;
}) => {
  const { t } = useTranslation();
  const [isFunding, setIsFunding] = useState(false);
  const [notice, setNotice] = useState<{ isError: boolean; text: string }>();

  // Other networks have no web faucet, so the wallet asks the node's faucet.
  const fund = async () => {
    setIsFunding(true);
    setNotice(undefined);
    try {
      await thruputRequest(ThruputUiAction.AIRDROP, {
        account: account.address,
      });
      setNotice({ isError: false, text: t("Test funding confirmed.") });
    } catch (cause) {
      setNotice({ isError: true, text: errorText(t, cause) });
    } finally {
      setIsFunding(false);
    }
  };
  const descriptions: Record<string, string> = {
    faucet: t("Get Futurenet test tokens."),
    swap: t("Swap Futurenet test tokens."),
    launchpad: t("Create and launch tokens."),
    voting: t("Vote on proposals on chain."),
    airdrop: t("Claim test token airdrops."),
    counter: t("Update a shared on-chain counter."),
  };
  const isFuturenet = wallet.network === ThruputNetwork.FUTURENET;

  // The markup of Varial's ProtocolRow. The apps have no icon images, so each
  // shows a design-system icon in the same 32px tile.
  const renderRow = ({
    id,
    name,
    description,
    icon,
    action,
    onClick,
    isDisabled = false,
    isExternal = true,
  }: {
    id: string;
    name: string;
    description: string;
    icon: React.ReactNode;
    action: string;
    onClick: () => void;
    isDisabled?: boolean;
    isExternal?: boolean;
  }) => (
    <div
      key={id}
      className="ProtocolRow ThruputDiscover__row"
      data-testid="thruput-discover-row"
      role="button"
      aria-disabled={isDisabled || undefined}
      tabIndex={isDisabled ? undefined : 0}
      onClick={() => {
        if (!isDisabled) onClick();
      }}
      onKeyDown={activateOnKey(() => {
        if (!isDisabled) onClick();
      })}
    >
      <span className="ProtocolRow__icon ThruputDiscover__icon">{icon}</span>
      <div className="ProtocolRow__label">
        <Text as="div" size="sm" weight="medium">
          {name}
        </Text>
        <div className="ProtocolRow__label__subtitle">
          <Text as="div" size="xs" weight="medium">
            {description}
          </Text>
        </div>
      </div>
      <button
        type="button"
        className="ProtocolRow__open-button"
        data-testid={`thruput-discover-${id}`}
        disabled={isDisabled}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
      >
        <Text as="div" size="sm" weight="semi-bold">
          {action}
        </Text>
        {isExternal ? (
          <div className="ProtocolRow__open-button__icon">
            <Icon.LinkExternal01 />
          </div>
        ) : null}
      </button>
    </div>
  );

  return (
    <>
      {/* A tab root has nowhere to go back to. */}
      <SubviewHeader title={t("Discover")} hasBackButton={false} isFloating />
      <View.Content hasNoTopPadding>
        <div className="DiscoverHome__sections">
          {notice ? (
            <Notification
              variant={notice.isError ? "error" : "success"}
              title={notice.text}
            />
          ) : null}
          <div className="DiscoverSection">
            <div className="DiscoverSection__header">
              <Text as="div" size="sm" weight="semi-bold">
                {t("dApps")}
              </Text>
            </div>
            <div className="DiscoverSection__list">
              {isFuturenet
                ? APPS.map((app) =>
                    renderRow({
                      id: app.id,
                      name: app.name,
                      description: descriptions[app.id],
                      icon: app.icon,
                      action: t("Open"),
                      onClick: () => openTab(app.url),
                    }),
                  )
                : renderRow({
                    id: "faucet",
                    name: t("Faucet"),
                    description: isFunding
                      ? t("Funding…")
                      : t("Get test tokens from this network."),
                    icon: <Icon.Droplets01 />,
                    action: t("Fund account"),
                    onClick: fund,
                    isDisabled: isFunding,
                    isExternal: false,
                  })}
            </div>
          </div>
        </div>
        {isFuturenet ? null : (
          <div className="DiscoverHome__footer">
            <Text
              as="div"
              size="xs"
              weight="regular"
              addlClassName="DiscoverHome__footer__copy"
            >
              {t("Example apps are available on Thruput Futurenet.")}
            </Text>
          </div>
        )}
      </View.Content>
    </>
  );
};
