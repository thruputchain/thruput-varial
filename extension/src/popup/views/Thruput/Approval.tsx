import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Checkbox, Icon, Notification } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { Loading } from "popup/components/Loading";
import { DomainScanModalInfo } from "popup/components/ModalInfo";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { thruputRequest } from "popup/helpers/thruput";
import {
  ThruputUiAction,
  type ThruputPendingReview,
  type ThruputState,
} from "thruput/types";

import { ThruputAccountKey } from "./AccountKey";
import { TransactionReview } from "./TransactionReview";
import { errorText, networkLabel, siteHost } from "./helpers";

import "popup/views/GrantAccess/styles.scss";

interface ApprovalProps {
  id: string;
  wallet: ThruputState;
}

/**
 * The window for a connect or sign request from an app. It has the layout of
 * Varial's request windows. Closing the sheet rejects the request.
 */
export const Approval = ({ id, wallet }: ApprovalProps) => {
  const { t } = useTranslation();
  const [review, setReview] = useState<ThruputPendingReview>();
  const [accounts, setAccounts] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [simulation, setSimulation] = useState<string>();
  useEffect(() => {
    let live = true;
    void thruputRequest(ThruputUiAction.APPROVAL, { id })
      .then((value) => {
        if (live) {
          setReview(value);
          setAccounts(value.accounts.slice(0, 1).map((a) => a.address));
        }
      })
      .catch((cause: unknown) => {
        if (live) setError(errorText(t, cause));
      });
    return () => {
      live = false;
    };
  }, [id, t]);
  const decide = async (accepted: boolean) => {
    setBusy(true);
    setError("");
    try {
      // The background closes this window when the request ends.
      await thruputRequest(ThruputUiAction.DECIDE, { id, accepted, accounts });
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setBusy(false);
    }
  };
  const simulate = async (account: string) => {
    setBusy(true);
    setError("");
    try {
      const result = await thruputRequest(ThruputUiAction.SIMULATE, {
        id,
        account,
      });
      setSimulation(JSON.stringify(result, null, 2));
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setBusy(false);
    }
  };

  const errorNotice = error ? (
    <div role="alert">
      <Notification variant="error" title={error} />
    </div>
  ) : null;

  if (!review) {
    return error ? <View.Content>{errorNotice}</View.Content> : <Loading />;
  }

  if (!review.transaction) {
    const domain = siteHost(review.origin);
    const isSingle = review.accounts.length === 1;
    return (
      <SlideupModal
        isModalOpen
        setIsModalOpen={() => {
          if (!busy) void decide(false);
        }}
        ariaLabel={t("Connection Request")}
      >
        <SheetLayout
          data-testid="thruput-connect"
          footer={
            <div className="GrantAccess__Footer">
              <span className="GrantAccess__Warning">
                {t("Only confirm if you trust this site")}
              </span>
              <div className="GrantAccess__ButtonsContainer">
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="tertiary"
                  disabled={busy}
                  onClick={() => decide(false)}
                  data-testid="thruput-approval-cancel"
                >
                  <span className="GrantAccess__CancelBtn">{t("Cancel")}</span>
                </Button>
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="secondary"
                  isLoading={busy}
                  disabled={busy || !accounts.length}
                  onClick={() => decide(true)}
                  data-testid="thruput-approval-confirm"
                >
                  {t("Connect")}
                </Button>
              </div>
            </div>
          }
        >
          {errorNotice}
          {/* Thruput has no site scan, so the scan banner never shows. */}
          <DomainScanModalInfo
            domain={domain}
            isMalicious={false}
            onClick={() => {}}
            subject={t(
              "Allow {{domain}} to view your wallet address, balance, activity and request approval for transactions",
              { domain },
            )}
          >
            <div className="GrantAccess__SigningWith">
              <div className="GrantAccess__Detail">
                <div className="GrantAccess__Detail__Label">
                  <Icon.Wallet01 />
                  <span>{t("Wallet")}</span>
                </div>
                {isSingle ? (
                  <div className="GrantAccess__Detail__Value">
                    <ThruputAccountKey account={review.accounts[0]} />
                  </div>
                ) : null}
              </div>
              {/* Varial connects one wallet. Thruput lets the user choose
                  which accounts the site sees. */}
              {isSingle
                ? null
                : review.accounts.map((account) => (
                    <div
                      className="GrantAccess__Detail ThruputApproval__account"
                      key={account.address}
                      data-testid="thruput-connect-account"
                    >
                      <Checkbox
                        id={`thruput-connect-${account.address}`}
                        fieldSize="sm"
                        label={account.name}
                        checked={accounts.includes(account.address)}
                        disabled={busy}
                        onChange={(event) =>
                          setAccounts(
                            event.target.checked
                              ? [...accounts, account.address]
                              : accounts.filter((a) => a !== account.address),
                          )
                        }
                      />
                      <div className="GrantAccess__Detail__Value">
                        <ThruputAccountKey account={account} />
                      </div>
                    </div>
                  ))}
              <div className="GrantAccess__Detail">
                <div className="GrantAccess__Detail__Label">
                  <Icon.Globe02 />
                  <span>{t("Network")}</span>
                </div>
                <div className="GrantAccess__Detail__Value">
                  <span>
                    {networkLabel(t, wallet.network, wallet.customNetworks)}
                  </span>
                </div>
              </div>
            </div>
          </DomainScanModalInfo>
        </SheetLayout>
      </SlideupModal>
    );
  }

  return (
    <>
      <View.AppHeader pageTitle={t("Thruput")} />
      <View.Content>
        <div className="Thruput">
          <h1>{t("Review Thruput transaction")}</h1>
          {error ? (
            <p role="alert" className="Thruput__notice">
              {error}
            </p>
          ) : null}
          <p className="Thruput__address">{review.origin}</p>
          <details>
            <summary>{t("Network identity")}</summary>
            <p className="Thruput__address">{review.networkHash}</p>
          </details>
          <TransactionReview review={review.transaction} />
          <Button
            type="button"
            size="md"
            variant="tertiary"
            disabled={busy || !review.account}
            onClick={() => {
              if (review.account) void simulate(review.account);
            }}
          >
            {t("Simulate invocation")}
          </Button>
          {simulation ? (
            <details open>
              <summary>{t("Simulation result")}</summary>
              <p>
                {t(
                  "Simulation uses a snapshot. It does not guarantee submission or execution.",
                )}
              </p>
              <pre>{simulation}</pre>
            </details>
          ) : null}
          <div className="Thruput__actions">
            <Button
              type="button"
              size="md"
              variant="tertiary"
              disabled={busy}
              onClick={() => decide(false)}
            >
              {t("Reject")}
            </Button>
            <Button
              type="button"
              size="md"
              variant="secondary"
              disabled={busy}
              onClick={() => decide(true)}
            >
              {t("Approve signature")}
            </Button>
          </div>
        </div>
      </View.Content>
    </>
  );
};
