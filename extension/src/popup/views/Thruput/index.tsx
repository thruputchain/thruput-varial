import React from "react";
import { Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { View } from "popup/basics/layout/View";
import { ROUTES } from "popup/constants/routes";

import { ThruputActivity } from "./Activity";
import { ThruputAddToken } from "./AddToken";
import { Approval } from "./Approval";
import { ThruputDiscover } from "./Discover";
import { ThruputGate } from "./Gate";
import { ThruputHome } from "./Home";
import { ThruputImportAccount } from "./ImportAccount";
import { ThruputReceive } from "./Receive";
import { ThruputSend } from "./Send";

import "./styles.scss";

/** The home screen in Thruput mode. */
export const ThruputHomeRoute = () => (
  <ThruputGate>{(props) => <ThruputHome {...props} />}</ThruputGate>
);

const ThruputApproval = ({ id }: { id: string }) => {
  const { t } = useTranslation();
  return (
    <ThruputGate>
      {() => (
        <>
          <View.AppHeader pageTitle={t("Thruput")} />
          <View.Content>
            <Approval key={id} id={id} />
          </View.Content>
        </>
      )}
    </ThruputGate>
  );
};

/** All Thruput screens, under /thruput. Approval windows use ?approval=. */
export const Thruput = () => {
  const [searchParams] = useSearchParams();
  const approval = searchParams.get("approval");
  if (approval) return <ThruputApproval id={approval} />;

  return (
    <Routes>
      <Route index element={<ThruputHomeRoute />} />
      <Route
        path="send"
        element={
          <ThruputGate>{(props) => <ThruputSend {...props} />}</ThruputGate>
        }
      />
      <Route
        path="receive"
        element={
          <ThruputGate>{(props) => <ThruputReceive {...props} />}</ThruputGate>
        }
      />
      <Route
        path="activity"
        element={
          <ThruputGate>
            {(props) => (
              // A new account or network starts with an empty history.
              <ThruputActivity
                key={`${props.account.address}:${props.wallet.networkHash}`}
                {...props}
              />
            )}
          </ThruputGate>
        }
      />
      <Route
        path="add-token"
        element={
          <ThruputGate>{(props) => <ThruputAddToken {...props} />}</ThruputGate>
        }
      />
      <Route
        path="import"
        element={<ThruputGate>{() => <ThruputImportAccount />}</ThruputGate>}
      />
      <Route
        path="discover"
        element={
          <ThruputGate>{(props) => <ThruputDiscover {...props} />}</ThruputGate>
        }
      />
      {/* A popup can restore a path that no longer exists, such as the old
          /thruput/settings. It opens Home instead of a blank screen. */}
      <Route path="*" element={<Navigate to={ROUTES.account} replace />} />
    </Routes>
  );
};
