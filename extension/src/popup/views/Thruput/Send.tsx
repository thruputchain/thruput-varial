import React, { useEffect, useState, type FormEvent } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Input, Notification, Select } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { ROUTES } from "popup/constants/routes";
import {
  loadThruputBalances,
  loadThruputWallet,
  thruputBalancesSelector,
} from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { HOG_TOKEN } from "thruput/networks";
import { ThruputUiAction, type ThruputPreparedTransfer } from "thruput/types";

import {
  errorText,
  formatBalance,
  parseUserAddress,
  tokenLabel,
} from "./helpers";
import { TransactionCalls } from "./TransactionReview";

export const ThruputSend = ({ account }: { account: ThruputAccount }) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { balances } = useSelector(thruputBalancesSelector);
  const [token, setToken] = useState(HOG_TOKEN.address);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState<ThruputPreparedTransfer>();

  useEffect(() => {
    if (!balances) dispatch(loadThruputBalances(account.address));
  }, [dispatch, balances, account.address]);

  const tokens = balances ?? [HOG_TOKEN];
  const selected = balances?.find((item) => item.address === token);
  const recipientAddress = parseUserAddress(recipient);
  const hasRecipientError = recipient.trim() !== "" && !recipientAddress;

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recipientAddress) return;
    setIsBusy(true);
    setError("");
    try {
      setPrepared(
        await thruputRequest(ThruputUiAction.PREPARE_TRANSFER, {
          account: account.address,
          token,
          recipient: recipientAddress,
          amount: amount.trim(),
        }),
      );
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  const confirm = async () => {
    if (!prepared) return;
    setIsBusy(true);
    setError("");
    try {
      // The background signs only the transfer that it prepared and showed.
      await thruputRequest(ThruputUiAction.SEND, {
        account: account.address,
        id: prepared.id,
      });
      await dispatch(loadThruputWallet());
      dispatch(loadThruputBalances(account.address));
      navigateTo(ROUTES.thruputActivity, navigate);
    } catch (cause) {
      setPrepared(undefined);
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  if (prepared)
    return (
      <>
        <SubviewHeader title={t("Send")} />
        <View.Content>
          <div className="ThruputForm" data-testid="thruput-send-review">
            <TransactionCalls review={prepared.review} />
            <Button
              size="lg"
              variant="tertiary"
              isFullWidth
              isRounded
              disabled={isBusy}
              onClick={() => setPrepared(undefined)}
            >
              {t("Cancel")}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              isFullWidth
              isRounded
              isLoading={isBusy}
              data-testid="thruput-send-confirm"
              onClick={confirm}
            >
              {t("Confirm")}
            </Button>
          </div>
        </View.Content>
      </>
    );

  return (
    <>
      <SubviewHeader title={t("Send")} />
      <View.Content>
        <form className="ThruputForm" onSubmit={send}>
          {error ? <Notification variant="error" title={error} /> : null}
          <Select
            id="thruput-send-token"
            fieldSize="md"
            label={t("Asset")}
            value={token}
            disabled={isBusy}
            onChange={(event) => setToken(event.target.value)}
          >
            {tokens.map((item) => (
              <option key={item.address} value={item.address}>
                {tokenLabel(t, item)}
              </option>
            ))}
          </Select>
          <Input
            id="thruput-recipient"
            fieldSize="md"
            label={t("Recipient Thruput address")}
            placeholder={t("Z address")}
            value={recipient}
            disabled={isBusy}
            autoComplete="off"
            spellCheck={false}
            error={
              hasRecipientError
                ? t("Enter a valid Thruput address.")
                : undefined
            }
            onChange={(event) => setRecipient(event.target.value)}
          />
          <Input
            id="thruput-amount"
            fieldSize="md"
            label={t("Amount")}
            value={amount}
            disabled={isBusy}
            inputMode="decimal"
            autoComplete="off"
            note={
              selected?.balance !== undefined
                ? t("Available: {{amount}}", {
                    amount: formatBalance(selected.balance, selected.decimals),
                  })
                : undefined
            }
            onChange={(event) => setAmount(event.target.value)}
          />
          <div className="ThruputForm__note">
            {t(
              "No gas fee. Available native tokens provide scheduling capacity and fund storage deposits.",
            )}
          </div>
          <Button
            type="submit"
            size="lg"
            variant="secondary"
            isFullWidth
            isRounded
            isLoading={isBusy}
            disabled={isBusy || !recipientAddress || !amount.trim()}
          >
            {t("Review transfer")}
          </Button>
        </form>
      </View.Content>
    </>
  );
};
