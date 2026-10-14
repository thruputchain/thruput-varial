import React from "react";
import { useSelectedChain, WalletChain } from "popup/helpers/useSelectedChain";
import { Account } from "popup/views/Account";
import { ActiveTabProvider } from "popup/views/Account/contexts/activeTabContext";
import { Thruput } from "popup/views/Thruput";

export const Home = () => {
  const chain = useSelectedChain();
  return chain === WalletChain.STELLAR ? (
    <ActiveTabProvider>
      <Account />
    </ActiveTabProvider>
  ) : (
    <Thruput />
  );
};
