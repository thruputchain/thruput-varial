import React from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Icon } from "@stellar/design-system";

import { ROUTES } from "popup/constants/routes";
import HomeFilledIcon from "popup/assets/tab-home-filled.svg?react";
import CompassFilledIcon from "popup/assets/tab-compass-03-filled.svg?react";

import "popup/components/TabBar/styles.scss";

const THRUPUT_TAB_ROUTES: readonly string[] = [
  ROUTES.account,
  ROUTES.thruputActivity,
  ROUTES.thruputDiscover,
];

/** The routes that show the Thruput tab bar in Thruput mode. */
export const isThruputTabRoute = (pathname: string) =>
  THRUPUT_TAB_ROUTES.includes(pathname);

/** Varial's tab bar, with tabs that open the Thruput screens. */
export const ThruputTabBar = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const tabs = [
    {
      route: ROUTES.thruputActivity,
      label: t("Activity"),
      icon: <Icon.ClockRewind />,
      testId: "thruput-tab-activity",
    },
    {
      route: ROUTES.account,
      label: t("Home"),
      icon: <HomeFilledIcon />,
      testId: "thruput-tab-home",
    },
    {
      route: ROUTES.thruputDiscover,
      label: t("Discover"),
      icon: <Icon.Compass03 />,
      activeIcon: <CompassFilledIcon />,
      testId: "thruput-tab-discover",
    },
  ];

  return (
    <nav className="TabBar" data-testid="tab-bar">
      <div className="TabBar__inset">
        {tabs.map(({ route, label, icon, activeIcon, testId }) => {
          const isActive = pathname === route;
          return (
            <NavLink
              key={route}
              to={route}
              end
              replace
              className={({ isActive: active }) =>
                `TabBar__tab${active ? " TabBar__tab--active" : ""}`
              }
              aria-label={label}
              data-testid={testId}
              onClick={(event) => {
                if (isActive) event.preventDefault();
              }}
            >
              {isActive && activeIcon ? activeIcon : icon}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
};
