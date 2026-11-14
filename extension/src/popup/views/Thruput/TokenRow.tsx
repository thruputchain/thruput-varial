import React from "react";

import "popup/components/BalanceRow/styles.scss";

interface TokenRowProps {
  name: string;
  /** The letter in the token badge. */
  badge: string;
  amount: string;
  isNative?: boolean;
  onClick?: () => void;
}

/**
 * A Thruput token row. It uses Varial's BalanceRow styles, with a lettered
 * badge in place of an asset icon and no price column: Thruput test tokens
 * have no price.
 */
export const ThruputTokenRow = ({
  name,
  badge,
  amount,
  isNative = false,
  onClick,
}: TokenRowProps) => (
  <div
    className={`BalanceRow BalanceRow--divider${onClick ? " BalanceRow--clickable" : ""}`}
    data-testid="thruput-token-row"
    role={onClick ? "button" : undefined}
    tabIndex={onClick ? 0 : undefined}
    onClick={onClick}
    onKeyDown={(event) => {
      if (onClick && (event.key === "Enter" || event.key === " ")) onClick();
    }}
  >
    <div className="BalanceRow__left">
      <span
        className={`ThruputTokenRow__badge${isNative ? " ThruputTokenRow__badge--native" : ""}`}
        aria-hidden="true"
      >
        {badge}
      </span>
      <div className="BalanceRow__value">
        <span className="BalanceRow__code">{name}</span>
        <div className="BalanceRow__amount">{amount}</div>
      </div>
    </div>
  </div>
);
