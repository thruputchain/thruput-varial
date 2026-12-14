import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, CopyText, Icon, Link } from "@stellar/design-system";
import { useNavigate } from "react-router-dom";

import { View } from "popup/basics/layout/View";
import { ROUTES } from "popup/constants/routes";
import { navigateTo } from "popup/helpers/navigate";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "popup/basics/shadcn/Popover";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { SlideupModal } from "popup/components/SlideupModal";
import IconEllipsis from "popup/assets/icon-ellipsis.svg";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { HOG_TOKEN } from "thruput/networks";
import {
  ThruputUiAction,
  type ThruputBalance,
  type ThruputState,
} from "thruput/types";

import { ThruputActivityList } from "./ActivityList";
import {
  displayAddress,
  errorText,
  explorerLink,
  tokenAmount,
  tokenBadge,
  tokenLabel,
} from "./helpers";
import { ThruputToggleTokenSheet } from "./ToggleTokenSheet";

import "popup/components/account/AssetDetail/styles.scss";

interface TokenDetailProps {
  wallet: ThruputState;
  account: ThruputAccount;
  token: ThruputBalance;
  onClose: () => void;
  onRemoved: () => void;
}

/**
 * Varial's token details for a Thruput token: the balance and the token's
 * transfers, with a menu to copy the address, open the explorer and remove
 * a token that the user added. Thruput tokens have no price.
 */
export const ThruputTokenDetail = ({
  wallet,
  account,
  token,
  onClose,
  onRemoved,
}: TokenDetailProps) => {
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const isNative = token.address === HOG_TOKEN.address;
  const navigate = useNavigate();
  // Varial offers Send when the asset has a balance.
  const hasBalance =
    !token.error && token.balance !== undefined && BigInt(token.balance) > 0n;
  const explorer = explorerLink(wallet.network, "address", token.address);
  const label = tokenLabel(t, token);

  const remove = async () => {
    setIsBusy(true);
    setError("");
    try {
      await thruputRequest(ThruputUiAction.REMOVE_TOKEN, {
        account: account.address,
        token: token.address,
      });
      setIsRemoving(false);
      onRemoved();
      onClose();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <View>
      <SubviewHeader
        title={label}
        customBackIcon={<Icon.X />}
        customBackAction={onClose}
        rightButton={
          <Popover open={isMenuOpen} onOpenChange={setIsMenuOpen}>
            <PopoverTrigger
              asChild
              className="AssetDetail__options"
              onClick={() => setIsMenuOpen(true)}
            >
              <img
                src={IconEllipsis}
                alt={t("asset options")}
                data-testid="thruput-token-options"
              />
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="AssetDetail__options-actions"
            >
              <div className="AssetDetail__options-actions__row">
                <CopyText textToCopy={displayAddress(token.address)}>
                  <div className="action">
                    <div className="AssetDetail__options-actions__label">
                      {t("Copy address")}
                    </div>
                    <Icon.Copy01 />
                  </div>
                </CopyText>
              </div>
              {explorer ? (
                <div className="AssetDetail__options-actions__row">
                  <Link
                    className="action link"
                    variant="secondary"
                    rel="noreferrer"
                    target="_blank"
                    href={explorer}
                  >
                    <>
                      <div className="AssetDetail__options-actions__label">
                        {t("View on explorer")}
                      </div>
                      <Icon.LinkExternal01 />
                    </>
                  </Link>
                </div>
              ) : null}
              {token.manual ? (
                <div className="AssetDetail__options-actions__row AssetDetail__options-actions__row--destructive">
                  <button
                    type="button"
                    className="action"
                    data-testid="thruput-token-remove"
                    onClick={() => {
                      setIsMenuOpen(false);
                      setError("");
                      setIsRemoving(true);
                    }}
                  >
                    <div className="AssetDetail__options-actions__label">
                      {t("Remove")}
                    </div>
                    <Icon.MinusCircle />
                  </button>
                </div>
              ) : null}
            </PopoverContent>
          </Popover>
        }
      />
      <View.Content>
        <div
          className="AssetDetail__wrapper"
          data-testid="thruput-token-detail"
        >
          <div className="AssetDetail__network-icon">
            <span
              className={`ThruputTokenRow__badge ThruputTokenDetail__badge${
                isNative ? " ThruputTokenRow__badge--native" : ""
              }`}
              aria-hidden="true"
            >
              {tokenBadge(token)}
            </span>
          </div>
          <div className="AssetDetail__title">{label}</div>
          <div className="AssetDetail__balance-info">
            <div
              className="AssetDetail__balance"
              data-testid="thruput-token-balance"
            >
              <div className="AssetDetail__balance-label">
                <Icon.Coins01 />
                {t("Balance")}
              </div>
              <div>
                {token.error
                  ? t("Unavailable")
                  : tokenAmount(t, token, token.balance ?? "0", true)}
              </div>
            </div>
          </div>
          <div
            className="AssetDetail__list"
            data-testid="thruput-token-activity"
          >
            <ThruputActivityList
              wallet={wallet}
              account={account}
              tokenAddress={token.address}
            />
          </div>
        </div>
      </View.Content>
      {hasBalance ? (
        <div className="AssetDetail__actions-container">
          <Button
            data-testid="thruput-token-send"
            variant="secondary"
            size="lg"
            isRounded
            isFullWidth
            onClick={() =>
              navigateTo(
                ROUTES.thruputSend,
                navigate,
                `?asset=${encodeURIComponent(token.address)}&return_to=token_detail`,
              )
            }
          >
            {t("Send")}
          </Button>
        </div>
      ) : null}
      <SlideupModal
        isModalOpen={isRemoving}
        setIsModalOpen={() => setIsRemoving(false)}
        ariaLabel={t("Remove token")}
      >
        {isRemoving ? (
          <ThruputToggleTokenSheet
            token={token}
            account={account}
            isRemove
            notes={[
              t(
                "Your balance stays in your account. You can add the token again at any time.",
              ),
            ]}
            error={error}
            isBusy={isBusy}
            onCancel={() => setIsRemoving(false)}
            onConfirm={remove}
          />
        ) : (
          <></>
        )}
      </SlideupModal>
    </View>
  );
};
