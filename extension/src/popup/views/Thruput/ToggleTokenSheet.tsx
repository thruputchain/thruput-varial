import React from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Icon, Text } from "@stellar/design-system";

import { SheetLayout } from "popup/components/SheetLayout";
import type { ThruputAccount } from "thruput/accounts";
import type { ThruputToken } from "thruput/networks";

import { ThruputAccountKey } from "./AccountKey";
import {
  displayAddress,
  shortAddress,
  tokenBadge,
  tokenLabel,
} from "./helpers";

import "popup/components/manageAssets/ManageAssetRows/ToggleTokenInternal/styles.scss";

/** Varial's sheet to add a token to the wallet or remove it. */
export const ThruputToggleTokenSheet = ({
  token,
  account,
  isRemove,
  notes,
  error,
  isBusy,
  onCancel,
  onConfirm,
}: {
  token: ThruputToken;
  account: ThruputAccount;
  isRemove: boolean;
  /** Lines under Varial's description. */
  notes: string[];
  error?: string;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <SheetLayout
      footer={
        <div className="ToggleToken__Actions">
          <Button
            isRounded
            isFullWidth
            size="lg"
            variant="tertiary"
            disabled={isBusy}
            onClick={onCancel}
          >
            {t("Cancel")}
          </Button>
          <Button
            variant="secondary"
            isFullWidth
            isRounded
            size="lg"
            isLoading={isBusy}
            disabled={isBusy}
            data-testid="thruput-token-confirm"
            onClick={onConfirm}
          >
            {t("Confirm")}
          </Button>
        </div>
      }
    >
      <div
        className="ToggleToken__wrapper"
        data-testid={
          isRemove ? "thruput-remove-token-sheet" : "thruput-add-token-sheet"
        }
      >
        <div className="ToggleToken__wrapper__body">
          <div className="ToggleToken__wrapper__header">
            <div className="ToggleToken__wrapper__code-logo">
              <Text
                as="div"
                size="sm"
                weight="bold"
                addlClassName="ToggleToken__wrapper--logo-label"
              >
                {tokenBadge(token)}
              </Text>
            </div>
            <Text as="div" size="sm" weight="medium">
              {tokenLabel(t, token)}
            </Text>
            <div className="ToggleToken__wrapper__badge">
              <Badge
                size="sm"
                variant="secondary"
                icon={<Icon.PlusCircle />}
                iconPosition="left"
              >
                {isRemove ? t("Remove Token") : t("Add Token")}
              </Badge>
            </div>
          </div>
          <div className="ToggleToken__Description">
            {isRemove
              ? t("Remove token from your account balance view")
              : t(
                  "Allow token to be displayed and used with this wallet address",
                )}
          </div>
          {notes.map((note) => (
            <div key={note} className="ToggleToken__Description">
              {note}
            </div>
          ))}
          {error ? (
            <div className="ToggleToken__Description" role="alert">
              {error}
            </div>
          ) : null}
          <div className="ToggleToken__Metadata">
            <div className="ToggleToken__Metadata__Row">
              <div className="ToggleToken__Metadata__Label">
                <Icon.Wallet01 />
                <span>{t("Wallet")}</span>
              </div>
              <div className="ToggleToken__Metadata__Value">
                <ThruputAccountKey account={account} />
              </div>
            </div>
            <div className="ToggleToken__Metadata__Row">
              <div className="ToggleToken__Metadata__Label">
                <Icon.File02 />
                <span>{t("Contract")}</span>
              </div>
              <div
                className="ToggleToken__Metadata__Value"
                title={displayAddress(token.address)}
              >
                {shortAddress(token.address)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </SheetLayout>
  );
};
