import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Icon, Notification } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { showToast } from "popup/basics/shadcn/Toast";
import { SlideupModal } from "popup/components/SlideupModal";
import { SheetLayout } from "popup/components/SheetLayout";
import {
  SheetHeader,
  SheetHeaderAction,
  SheetHeaderLayout,
} from "popup/components/SheetHeader";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { RenameWallet } from "popup/components/account/RenameWallet";
import { ROUTES } from "popup/constants/routes";
import { allAccountsSelector } from "popup/ducks/accountServices";
import { loadThruputWallet } from "popup/ducks/thruput";
import { navigateTo, openTab } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import type { ThruputAccount } from "thruput/accounts";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import {
  displayAddress,
  errorText,
  explorerLink,
  shortAddress,
  activateOnKey,
} from "./helpers";

import "popup/components/account/AccountSheet/styles.scss";
import "popup/components/account/AddWallet/styles.scss";
import "popup/components/account/WalletRow/styles.scss";

type SheetBody = "list" | "rename" | "add";

interface AccountSheetProps {
  wallet: ThruputState;
  account: ThruputAccount;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * The Wallets sheet in Thruput mode. It has the markup and styles of Varial's
 * AccountSheet: the selected account with its actions, the list of accounts,
 * and Add wallet and Rename as bodies of the same sheet. The accounts use the
 * same keys and names as the Stellar wallets, with their Thruput addresses.
 */
export const AccountSheet = ({
  wallet,
  account,
  isOpen,
  onClose,
}: AccountSheetProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  // The Stellar wallets: their names, and whether each one was imported.
  const allAccounts = useSelector(allAccountsSelector) ?? [];
  const [body, setBody] = useState<SheetBody>("list");
  const [error, setError] = useState("");

  // Always open on the list.
  useEffect(() => {
    if (isOpen) {
      setBody("list");
      setError("");
    }
  }, [isOpen]);

  const explorer = explorerLink(wallet.network, "address", account.address);
  const canRename = allAccounts.some(
    (item) => item.publicKey === account.stellarPublicKey,
  );

  const select = async (address: string) => {
    setError("");
    try {
      if (address !== account.address)
        await thruputRequest(ThruputUiAction.SELECT_ACCOUNT, {
          account: address,
        });
      await dispatch(loadThruputWallet());
      onClose();
    } catch (cause) {
      setError(errorText(t, cause));
    }
  };

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(displayAddress(account.address));
      showToast(() => (
        <Notification
          variant="success"
          title={t("Address {{address}} copied!", {
            address: shortAddress(account.address),
          })}
        />
      ));
    } catch {
      showToast(() => (
        <Notification
          variant="error"
          title={t("Couldn’t copy your wallet address")}
        />
      ));
    }
  };

  const addActions = [
    {
      icon: <Icon.PlusCircle />,
      title: t("Create a new wallet"),
      description: t("Create a wallet from your seed phrase"),
      link: ROUTES.addAccount,
    },
    {
      icon: <Icon.Download01 />,
      title: t("Import a Thruput prototype account"),
      description: t("Add an account from an older Thruput prototype wallet"),
      link: ROUTES.thruputImport,
    },
  ];

  const renderSheet = () => {
    if (body === "rename" && canRename) {
      // RenameWallet has its own header. A new name is the Stellar wallet's
      // name, which the Thruput account shows too.
      return {
        header: undefined,
        footer: undefined,
        content: (
          <RenameWallet
            allAccounts={allAccounts}
            publicKey={account.stellarPublicKey}
            onSubmit={() => dispatch(loadThruputWallet())}
            onClose={() => setBody("list")}
          />
        ),
      };
    }

    if (body === "add") {
      return {
        header: (
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={t("Add wallet")}
            leading={
              <SheetHeaderAction
                onClick={() => setBody("list")}
                aria-label={t("Back")}
                data-testid="account-sheet-add-back"
              >
                <Icon.ArrowLeft />
              </SheetHeaderAction>
            }
            onClose={onClose}
            closeTestId="AccountSheet__close"
          />
        ),
        footer: undefined,
        content: (
          <div className="AddWallet">
            {addActions.map((action) => (
              <Link
                className="AddWallet__row"
                key={action.link}
                to={action.link}
              >
                <div className="AddWallet__row__icon">{action.icon}</div>
                <div className="AddWallet__row__title">{action.title}</div>
                <div className="AddWallet__row__description">
                  {action.description}
                </div>
              </Link>
            ))}
          </div>
        ),
      };
    }

    return {
      header: (
        <SheetHeader
          leading={
            <SheetHeaderAction
              onClick={() => navigateTo(ROUTES.settings, navigate)}
              aria-label={t("Settings")}
              data-testid="account-sheet-settings"
            >
              <Icon.Settings02 />
            </SheetHeaderAction>
          }
          onClose={onClose}
          closeTestId="AccountSheet__close"
        />
      ),
      footer: (
        <div className="AccountSheet__add-wallet">
          <Button
            size="xl"
            isRounded
            variant="tertiary"
            iconPosition="left"
            icon={<Icon.Plus />}
            onClick={() => setBody("add")}
            data-testid="thruput-add-wallet"
          >
            {t("Add wallet")}
          </Button>
        </div>
      ),
      content: (
        <>
          <div className="AccountSheet__identity" data-testid="wallets-header">
            <div className="AccountSheet__identity__identicon">
              <IdenticonImg publicKey={account.stellarPublicKey} />
            </div>
            <div className="AccountSheet__identity__text">
              <div className="AccountSheet__identity__name">{account.name}</div>
              <div
                className="AccountSheet__identity__address"
                data-testid="thruput-wallets-header-address"
              >
                {shortAddress(account.address)}
              </div>
            </div>
            <div className="AccountSheet__identity__actions">
              <button
                className="AccountSheet__identity__action"
                onClick={() => navigateTo(ROUTES.thruputReceive, navigate)}
                data-testid="wallets-header-qr"
                aria-label={t("Show QR code")}
              >
                <Icon.QrCode02 />
              </button>
              <button
                className="AccountSheet__identity__action"
                onClick={copyAddress}
                data-testid="wallets-header-copy"
                aria-label={t("Copy wallet address")}
              >
                <Icon.Copy01 />
              </button>
              {/* Only networks with an explorer, as Varial shows
                  stellar.expert only where it supports the network. */}
              {explorer ? (
                <button
                  className="AccountSheet__identity__action"
                  onClick={() => openTab(explorer)}
                  data-testid="wallets-header-explorer"
                  aria-label={t("View on explorer")}
                >
                  <Icon.LinkExternal01 />
                </button>
              ) : null}
              {canRename ? (
                <button
                  className="AccountSheet__identity__action"
                  onClick={() => setBody("rename")}
                  data-testid="wallets-header-edit-name"
                  aria-label={t("Rename wallet")}
                >
                  <Icon.Edit01 />
                </button>
              ) : null}
            </div>
          </div>

          <div className="AccountSheet__divider" />

          <div className="AccountSheet__list">
            {error ? <Notification variant="error" title={error} /> : null}
            {wallet.accounts.map((item) => {
              const isSelected = item.address === account.address;
              const isImported = !!allAccounts.find(
                (stellar) => stellar.publicKey === item.stellarPublicKey,
              )?.imported;
              // The markup of Varial's WalletRow, which shows a Stellar
              // address. Thruput test tokens have no USD value, so the
              // balance column is empty.
              return (
                <div
                  key={item.address}
                  className="WalletRow"
                  onClick={() => select(item.address)}
                  onKeyDown={activateOnKey(() => select(item.address))}
                  role="button"
                  tabIndex={0}
                  aria-current={isSelected ? true : undefined}
                  data-testid="thruput-wallet-row"
                >
                  <div className="WalletRow__identicon">
                    <div className="identicon-wrapper">
                      <IdenticonImg publicKey={item.stellarPublicKey} />
                    </div>
                    {isSelected ? (
                      <div className="WalletRow__identicon__selected-check">
                        <Icon.Check />
                      </div>
                    ) : null}
                  </div>
                  <div className="WalletRow__details">
                    <p className="detail-name">{item.name}</p>
                    <p className="detail-address">
                      {shortAddress(item.address)}
                      {isImported ? (
                        <>
                          <span className="detail-separator" aria-hidden="true">
                            •
                          </span>
                          <span className="detail-imported">
                            {t("Imported")}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="WalletRow__balance" />
                </div>
              );
            })}
          </div>
        </>
      ),
    };
  };

  const { header, footer, content } = renderSheet();

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Wallets")}
    >
      <SheetLayout
        header={header}
        footer={footer}
        data-testid="ThruputAccountSheet"
      >
        <div className="AccountSheet">{content}</div>
      </SheetLayout>
    </SlideupModal>
  );
};
