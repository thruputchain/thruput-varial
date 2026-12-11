import React, { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Badge, Button, Icon, Text } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { FormRows } from "popup/basics/Forms";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { InfoBottomSheet } from "popup/components/InfoBottomSheet";
import {
  SearchInput,
  SearchResults,
} from "popup/components/manageAssets/AssetResults";
import { ManageAssetRowButton } from "popup/components/manageAssets/ManageAssetRowButton";
import { loadThruputBalances } from "popup/ducks/thruput";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { HOG_TOKEN, type ThruputToken } from "thruput/networks";
import { ThruputUiAction } from "thruput/types";

import { ThruputAccountKey } from "./AccountKey";
import {
  displayAddress,
  errorText,
  parseUserAddress,
  shortAddress,
  tokenBadge,
  tokenLabel,
} from "./helpers";

import "popup/components/AssetListRow/styles.scss";
import "popup/components/manageAssets/AddAsset/styles.scss";
import "popup/components/manageAssets/AssetResults/styles.scss";
import "popup/components/manageAssets/ManageAssetRows/styles.scss";
import "popup/components/manageAssets/ManageAssetRows/ToggleTokenInternal/styles.scss";

const LOOKUP_DELAY_MS = 500;

type LookupResult = ThruputToken & { tracked: boolean };

/**
 * Varial's "Add by address" screen for Thruput: the wallet reads the token
 * from its contract and shows it, and the user adds it from a confirm sheet.
 */
export const ThruputAddToken = ({ account }: { account: ThruputAccount }) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const [value, setValue] = useState("");
  const [result, setResult] = useState<LookupResult>();
  const [isSearching, setIsSearching] = useState(false);
  const [isNotFound, setIsNotFound] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const address = parseUserAddress(value);

  useEffect(() => {
    setResult(undefined);
    setIsNotFound(false);
    if (!address) return undefined;
    let isCurrent = true;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const token = await thruputRequest(ThruputUiAction.LOOKUP_TOKEN, {
          account: account.address,
          token: address,
        });
        if (isCurrent) setResult(token);
      } catch {
        if (isCurrent) setIsNotFound(true);
      } finally {
        if (isCurrent) setIsSearching(false);
      }
    }, LOOKUP_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [address, account.address]);

  const add = async () => {
    if (!result) return;
    setIsAdding(true);
    setAddError("");
    try {
      await thruputRequest(ThruputUiAction.ADD_TOKEN, {
        account: account.address,
        token: result.address,
      });
      setResult({ ...result, tracked: true });
      setIsConfirming(false);
      dispatch(loadThruputBalances(account.address));
    } catch (cause) {
      setAddError(errorText(t, cause));
    } finally {
      setIsAdding(false);
    }
  };

  const isNative = result?.address === HOG_TOKEN.address;
  const badge = result ? (
    <span
      className={`ThruputTokenRow__badge${
        isNative ? " ThruputTokenRow__badge--native" : ""
      }`}
      aria-hidden="true"
    >
      {tokenBadge(result)}
    </span>
  ) : null;

  return (
    <>
      <SubviewHeader title={t("Add by address")} />
      <View.Content hasNoTopPadding>
        <FormRows>
          <div>
            <SearchInput
              id="thruput-token-address"
              placeholder={t("Enter token contract address")}
              value={value}
              spellCheck={false}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setValue(event.target.value)
              }
              data-testid="thruput-token-search"
            />
          </div>
          <SearchResults isSearching={isSearching} resultsRef={resultsRef}>
            {result ? (
              <div className="ManageAssetRows__scrollbar">
                {/* The native token is built in, not unverified. */}
                {isNative ? null : (
                  <button
                    type="button"
                    className="ManageAssetRows__list-header"
                    aria-label={t("Unverified token")}
                    onClick={() => setIsInfoOpen(true)}
                  >
                    <span>{t("Unverified")}</span>
                    <Icon.InfoCircle />
                  </button>
                )}
                <div className="ManageAssetRows__content">
                  <div
                    className="ManageAssetRows__row"
                    data-testid="thruput-token-result"
                  >
                    <div className="AssetListRow">
                      <div className="AssetListRow__body">
                        {badge}
                        <div className="AssetListRow__info">
                          <div className="AssetListRow__code">
                            {tokenLabel(t, result)}
                          </div>
                          <div className="AssetListRow__domain">
                            {shortAddress(result.address)}
                          </div>
                        </div>
                      </div>
                      {result.tracked ? (
                        // Varial's menu for a token the wallet has. The
                        // address is the token's canonical name here.
                        <ManageAssetRowButton
                          code={displayAddress(result.address)}
                          issuer=""
                          isTrustlineActive
                          isRemovable={false}
                          isLoading={false}
                          onClick={() => {}}
                        />
                      ) : (
                        <div className="ManageAssetRowButton">
                          <Button
                            size="md"
                            variant="tertiary"
                            type="button"
                            data-testid="thruput-token-add"
                            onClick={() => {
                              setAddError("");
                              setIsConfirming(true);
                            }}
                          >
                            <div className="ManageAssetRowButton__label">
                              {t("Add")}
                            </div>
                            <Icon.PlusCircle />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
            {value.trim() && !address ? (
              <div className="AddAsset__not-found">
                {t("Enter a valid Thruput address.")}
              </div>
            ) : isNotFound && !isSearching ? (
              <div className="AddAsset__not-found">{t("Asset not found")}</div>
            ) : null}
          </SearchResults>
        </FormRows>
      </View.Content>
      <SlideupModal
        isModalOpen={isConfirming}
        setIsModalOpen={() => setIsConfirming(false)}
        ariaLabel={t("Manage token")}
      >
        {isConfirming && result ? (
          <SheetLayout
            footer={
              <div className="ToggleToken__Actions">
                <Button
                  isRounded
                  isFullWidth
                  size="lg"
                  variant="tertiary"
                  disabled={isAdding}
                  onClick={() => setIsConfirming(false)}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  variant="secondary"
                  isFullWidth
                  isRounded
                  size="lg"
                  isLoading={isAdding}
                  disabled={isAdding}
                  data-testid="thruput-token-confirm"
                  onClick={add}
                >
                  {t("Confirm")}
                </Button>
              </div>
            }
          >
            <div
              className="ToggleToken__wrapper"
              data-testid="thruput-add-token-sheet"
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
                      {tokenBadge(result)}
                    </Text>
                  </div>
                  <Text as="div" size="sm" weight="medium">
                    {tokenLabel(t, result)}
                  </Text>
                  <div className="ToggleToken__wrapper__badge">
                    <Badge
                      size="sm"
                      variant="secondary"
                      icon={<Icon.PlusCircle />}
                      iconPosition="left"
                    >
                      {t("Add Token")}
                    </Badge>
                  </div>
                </div>
                <div className="ToggleToken__Description">
                  {t(
                    "Allow token to be displayed and used with this wallet address",
                  )}
                </div>
                <div className="ToggleToken__Description">
                  {t(
                    "Token names and symbols are supplied by the contract and are not verified.",
                  )}
                </div>
                {addError ? (
                  <div className="ToggleToken__Description" role="alert">
                    {addError}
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
                      title={displayAddress(result.address)}
                    >
                      {shortAddress(result.address)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </SheetLayout>
        ) : (
          <></>
        )}
      </SlideupModal>
      <InfoBottomSheet
        isOpen={isInfoOpen}
        onClose={() => setIsInfoOpen(false)}
        title={t("Unverified token")}
      >
        {t(
          "Token names and symbols are supplied by the contract and are not verified.",
        )}
      </InfoBottomSheet>
    </>
  );
};
