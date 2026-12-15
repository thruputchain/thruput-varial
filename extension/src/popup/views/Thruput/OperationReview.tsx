import React from "react";
import { useTranslation } from "react-i18next";
import { Icon, Notification } from "@stellar/design-system";

import type { ThruputOperationReview } from "thruput/types";

import { displayAddress, shortAddress } from "./helpers";
import { Pair } from "./TransactionReview";

import "popup/views/SignTransaction/styles.scss";
import "popup/components/signTransaction/Operations/styles.scss";

/**
 * A SignedOp operation that a site asks the account to sign, in the layout of
 * Varial's sign window: the contract that acts on it, then the request that
 * the wallet typed from that contract's spec.
 */
export const OperationReview = ({
  operation,
}: {
  operation: ThruputOperationReview;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <Notification
        variant="warning"
        title={t(
          "This signature lets the contract below act on this request in your account's name until the expiry block. The site can submit it at any time before then. Only sign if you trust this site and the contract.",
        )}
      />
      <div
        className="SignTransaction__Metadata"
        data-testid="thruput-operation-summary"
      >
        <div className="SignTransaction__Metadata__Row">
          <div className="SignTransaction__Metadata__Label">
            <Icon.Cube02 />
            <span>{t("Contract")}</span>
          </div>
          <div
            className="SignTransaction__Metadata__Value"
            title={displayAddress(operation.verifyingContract)}
            data-testid="thruput-operation-contract"
          >
            {operation.verifyingContractName
              ? `${operation.verifyingContractName} · ${shortAddress(operation.verifyingContract)}`
              : shortAddress(operation.verifyingContract)}
          </div>
        </div>
        <div className="SignTransaction__Metadata__Row">
          <div className="SignTransaction__Metadata__Label">
            <Icon.Clock />
            <span>{t("Expires at block")}</span>
          </div>
          <div
            className="SignTransaction__Metadata__Value"
            data-testid="thruput-operation-expiry"
          >
            {t("{{height}} (in {{count}} blocks)", {
              height: operation.expiryHeight,
              count: Number(operation.blocksLeft),
            })}
          </div>
        </div>
      </div>
      <div className="Operations">
        <div className="Operations--wrapper">
          <div className="Operations--header">
            <Icon.CodeBrowser />
            <span className="OpType" data-testid="thruput-operation-type">
              {operation.requestType}
            </span>
          </div>
          <div className="Operations--item">
            <pre
              className="ThruputReview__simulation"
              data-testid="thruput-operation-request"
            >
              {operation.request}
            </pre>
            <Pair
              label={t("Verifying contract")}
              value={displayAddress(operation.verifyingContract)}
              isLong
            />
            <Pair label={t("Operation nonce")} value={operation.nonce} />
          </div>
        </div>
      </div>
    </>
  );
};
