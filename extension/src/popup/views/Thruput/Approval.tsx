import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Checkbox, Icon, Notification } from "@stellar/design-system";

import { View } from "popup/basics/layout/View";
import { Loading } from "popup/components/Loading";
import { DomainScanModalInfo } from "popup/components/ModalInfo";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { MultiPaneSlider } from "popup/components/SlidingPaneSwitcher";
import { SlideupModal } from "popup/components/SlideupModal";
import { getSiteFavicon } from "popup/helpers/getSiteFavicon";
import { thruputRequest } from "popup/helpers/thruput";
import {
  ThruputUiAction,
  type ThruputPendingReview,
  type ThruputState,
} from "thruput/types";

import { ThruputAccountKey } from "./AccountKey";
import { OperationReview } from "./OperationReview";
import { TransactionCalls, TransactionDetails } from "./TransactionReview";
import { chainNetworkLabel, errorText, siteHost } from "./helpers";

import "popup/components/PunycodedDomain/styles.scss";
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
  const [isSimulating, setIsSimulating] = useState(false);
  // 0: the summary. 1: the transaction details.
  const [pane, setPane] = useState(0);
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
    setIsSimulating(true);
    setError("");
    try {
      const result = await thruputRequest(ThruputUiAction.SIMULATE, {
        id,
        account,
      });
      setSimulation(JSON.stringify(result, null, 2));
    } catch (cause) {
      setError(errorText(t, cause));
      // The error shows on the first pane.
      setPane(0);
    } finally {
      setIsSimulating(false);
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

  if (!review.transaction && !review.operation) {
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
                        fieldSize="md"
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
                  <span>{chainNetworkLabel(t, wallet)}</span>
                </div>
              </div>
            </div>
          </DomainScanModalInfo>
        </SheetLayout>
      </SlideupModal>
    );
  }

  const domain = siteHost(review.origin);
  const signer = review.accounts.find(
    (item) => item.address === review.account,
  );
  const { transaction, operation } = review;
  const title = operation ? t("Sign Operation") : t("Confirm Transaction");
  return (
    <SlideupModal
      isModalOpen
      setIsModalOpen={() => {
        if (!busy) void decide(false);
      }}
      ariaLabel={title}
    >
      <SheetLayout
        data-testid="thruput-sign"
        header={
          pane === 1 ? (
            <SheetHeader
              layout={SheetHeaderLayout.Centered}
              title={t("Transaction Details")}
              onClose={() => setPane(0)}
            />
          ) : undefined
        }
        footer={
          <div className="SignTransaction__Actions">
            <div className="SignTransaction__Actions__BtnRow">
              <Button
                size="lg"
                isFullWidth
                isRounded
                variant="tertiary"
                disabled={busy}
                onClick={() => decide(false)}
                data-testid="thruput-approval-cancel"
              >
                <span className="SignTransaction__CancelBtn">
                  {t("Cancel")}
                </span>
              </Button>
              <Button
                size="lg"
                isFullWidth
                isRounded
                variant="secondary"
                isLoading={busy}
                disabled={busy}
                onClick={() => decide(true)}
                data-testid="thruput-approval-confirm"
              >
                {t("Confirm")}
              </Button>
            </div>
          </div>
        }
      >
        <div className="SignTransaction">
          <MultiPaneSlider
            activeIndex={pane}
            panes={[
              <div className="SignTransaction__Body" key="summary">
                <div className="SignTransaction__Body__Wrapper">
                  <div className="SignTransaction__TitleRow">
                    <img
                      className="PunycodedDomain__favicon"
                      src={getSiteFavicon(domain)}
                      alt={t("Site favicon")}
                    />
                    <div className="SignTransaction__TitleRow__Detail">
                      <span className="SignTransaction__TitleRow__Title">
                        {title}
                      </span>
                      <span
                        className="SignTransaction__TitleRow__Domain"
                        data-testid="thruput-sign-domain"
                      >
                        {domain}
                      </span>
                    </div>
                  </div>
                  {errorNotice}
                  {operation ? (
                    <OperationReview operation={operation} />
                  ) : transaction ? (
                    <>
                      <Notification
                        variant="warning"
                        title={t(
                          "Decoded calls are not verified effects. Only approve contracts you trust.",
                        )}
                      />
                      <TransactionCalls review={transaction} />
                    </>
                  ) : null}
                  <div className="SignTransaction__Metadata">
                    <div className="SignTransaction__Metadata__Row">
                      <div className="SignTransaction__Metadata__Label">
                        <Icon.Wallet01 />
                        <span>{t("Wallet")}</span>
                      </div>
                      <div className="SignTransaction__Metadata__Value">
                        {signer ? <ThruputAccountKey account={signer} /> : null}
                      </div>
                    </div>
                    <div className="SignTransaction__Metadata__Row">
                      <div className="SignTransaction__Metadata__Label">
                        <Icon.Globe02 />
                        <span>{t("Network")}</span>
                      </div>
                      <div className="SignTransaction__Metadata__Value">
                        {chainNetworkLabel(t, wallet)}
                      </div>
                    </div>
                    {/* Thruput has no transaction fee. */}
                    {transaction ? (
                      <div className="SignTransaction__Metadata__Row">
                        <div className="SignTransaction__Metadata__Label">
                          <Icon.Route />
                          <span>{t("Fee")}</span>
                        </div>
                        <div className="SignTransaction__Metadata__Value">
                          {t("None")}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  {transaction ? (
                    <div
                      className="SignTransaction__TransactionDetailsBtn"
                      role="button"
                      tabIndex={0}
                      onClick={() => setPane(1)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ")
                          setPane(1);
                      }}
                      data-testid="thruput-transaction-details-button"
                    >
                      <Icon.List />
                      <span>{t("Transaction details")}</span>
                    </div>
                  ) : null}
                </div>
              </div>,
              ...(transaction
                ? [
                    <TransactionDetails
                      key="details"
                      review={transaction}
                      networkHash={review.networkHash}
                      canSimulate={!!review.account && !busy}
                      isSimulating={isSimulating}
                      simulation={simulation}
                      onSimulate={() => {
                        if (review.account) void simulate(review.account);
                      }}
                    />,
                  ]
                : []),
            ]}
          />
        </div>
      </SheetLayout>
    </SlideupModal>
  );
};
