import React, { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, Icon } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { FormRows } from "popup/basics/Forms";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { SlideupModal } from "popup/components/SlideupModal";
import { InfoBottomSheet } from "popup/components/InfoBottomSheet";
import {
  SearchInput,
  SearchResults,
} from "popup/components/manageAssets/AssetResults";
import { ManageAssetRowButton } from "popup/components/manageAssets/ManageAssetRowButton";
import { loadThruputBalances } from "popup/ducks/thruput";
import { ThruputRequestError, thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { HOG_TOKEN, type ThruputToken } from "thruput/networks";
import { ThruputUiAction } from "thruput/types";

import {
  displayAddress,
  errorText,
  parseUserAddress,
  shortAddress,
  tokenBadge,
  tokenLabel,
} from "./helpers";
import { ThruputToggleTokenSheet } from "./ToggleTokenSheet";

import "popup/components/AssetListRow/styles.scss";
import "popup/components/manageAssets/AddAsset/styles.scss";
import "popup/components/manageAssets/AssetResults/styles.scss";
import "popup/components/manageAssets/ManageAssetRows/styles.scss";

const LOOKUP_DELAY_MS = 500;

type LookupResult = ThruputToken & { tracked: boolean };

/**
 * A lookup that reached the contract but could not read it as a token. Other
 * failures, such as a locked wallet or a changed network, have their own text.
 */
const isNotAToken = (cause: unknown) =>
  cause instanceof ThruputRequestError &&
  cause.code === -32603 &&
  cause.message !== "Unsupported token precision";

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
  const [lookupError, setLookupError] = useState("");
  const [isConfirming, setIsConfirming] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const address = parseUserAddress(value);

  useEffect(() => {
    setResult(undefined);
    setIsNotFound(false);
    setLookupError("");
    // An older lookup no longer reports back, so it cannot stop the spinner.
    setIsSearching(false);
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
      } catch (cause) {
        if (!isCurrent) return;
        if (isNotAToken(cause)) setIsNotFound(true);
        else setLookupError(errorText(t, cause));
      } finally {
        if (isCurrent) setIsSearching(false);
      }
    }, LOOKUP_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [address, account.address, t]);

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
            ) : lookupError && !isSearching ? (
              <div
                className="AddAsset__not-found"
                data-testid="thruput-token-lookup-error"
              >
                {lookupError}
              </div>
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
          <ThruputToggleTokenSheet
            token={result}
            account={account}
            isRemove={false}
            notes={[
              t(
                "Token names and symbols are supplied by the contract and are not verified.",
              ),
            ]}
            error={addError}
            isBusy={isAdding}
            onCancel={() => setIsConfirming(false)}
            onConfirm={add}
          />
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
