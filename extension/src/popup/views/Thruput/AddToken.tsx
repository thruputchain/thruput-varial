import React, { useState, type FormEvent } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Input, Notification } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { ROUTES } from "popup/constants/routes";
import { loadThruputBalances } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { ThruputUiAction } from "thruput/types";

import { errorText, parseUserAddress } from "./helpers";

export const ThruputAddToken = ({ account }: { account: ThruputAccount }) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const address = parseUserAddress(value);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!address) return;
    setIsBusy(true);
    setError("");
    try {
      await thruputRequest(ThruputUiAction.ADD_TOKEN, {
        account: account.address,
        token: address,
      });
      await dispatch(loadThruputBalances(account.address));
      navigateTo(ROUTES.account, navigate);
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <>
      <SubviewHeader title={t("Add token")} />
      <View.Content>
        <form className="ThruputForm" onSubmit={add}>
          {error ? <Notification variant="error" title={error} /> : null}
          <Input
            id="thruput-token-address"
            fieldSize="md"
            label={t("Token contract address")}
            placeholder={t("Z address")}
            value={value}
            disabled={isBusy}
            autoComplete="off"
            spellCheck={false}
            error={
              value.trim() && !address
                ? t("Enter a valid Thruput address.")
                : undefined
            }
            onChange={(event) => setValue(event.target.value)}
          />
          <div className="ThruputForm__note">
            {t(
              "Token names and symbols are supplied by the contract and are not verified.",
            )}
          </div>
          <Button
            type="submit"
            size="lg"
            variant="secondary"
            isFullWidth
            isRounded
            isLoading={isBusy}
            disabled={isBusy || !address}
          >
            {t("Add token")}
          </Button>
        </form>
      </View.Content>
    </>
  );
};
