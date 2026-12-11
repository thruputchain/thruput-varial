import React from "react";

import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import type { ThruputAccount } from "thruput/accounts";

import { displayAddress, shortAddress } from "./helpers";

import "popup/components/identicons/KeyIdenticon/styles.scss";

/**
 * The markup of Varial's KeyIdenticon: the account's identicon and its short
 * address. KeyIdenticon shows a Stellar key, so Thruput shows the Z address.
 */
export const ThruputAccountKey = ({
  account,
}: {
  account: Pick<ThruputAccount, "address" | "stellarPublicKey">;
}) => (
  <div className="KeyIdenticon">
    <div className="KeyIdenticon--icon" style={{ marginRight: "0.5rem" }}>
      <IdenticonImg publicKey={account.stellarPublicKey} />
    </div>
    <span
      className="KeyIdenticon--key"
      title={displayAddress(account.address)}
      data-testid="thruput-account-key"
    >
      {shortAddress(account.address)}
    </span>
  </div>
);
