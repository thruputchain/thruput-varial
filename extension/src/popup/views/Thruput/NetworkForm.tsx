import React, { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button, Checkbox, Input } from "@stellar/design-system";
import browser from "webextension-polyfill";

import type { AppDispatch } from "popup/App";
import { PillButton } from "popup/basics/buttons/PillButton";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { NetworkModal } from "popup/components/manageNetwork/NetworkModal";
import { ROUTES } from "popup/constants/routes";
import { loadThruputWallet } from "popup/ducks/thruput";
import { ThruputRequestError, thruputRequest } from "popup/helpers/thruput";
import {
  isCustomNetworkId,
  isThruputNetworkId,
  LOCALNET_PRESET_URL,
  MAX_CUSTOM_NETWORK_NAME,
  parseThruputRpcUrl,
  rpcHostPermission,
  THRUPUT_NETWORKS,
  ThruputNetwork,
  thruputNetworkInfo,
  type ThruputNetworkId,
} from "thruput/networks";
import { ThruputUiAction, type ThruputState } from "thruput/types";

import { errorText, networkLabel } from "./helpers";

import "popup/components/manageNetwork/NetworkForm/styles.scss";

/** The search parameter that names the network on the details page. */
export const NETWORK_SEARCH_PARAM = "network";

const UNREACHABLE_CODE = 4900;

interface Probe {
  name: string;
  rpcUrl: string;
  networkHash: string;
}

type Modal =
  | { type: "in-use" }
  | { type: "remove" }
  | { type: "unreachable"; rpcUrl: string }
  | { type: "identity"; probe: Probe };

/**
 * Varial's network form for Thruput: Add custom network, or the details of a
 * network. A custom network can be renamed, moved to another RPC of the same
 * network, or removed. The wallet adds a network only with the identity that
 * the user confirmed.
 */
export const ThruputNetworkForm = ({
  wallet,
  isEditing,
}: {
  wallet: ThruputState;
  isEditing: boolean;
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { search } = useLocation();

  const id = isEditing
    ? (new URLSearchParams(search).get(NETWORK_SEARCH_PARAM) ?? "")
    : "";
  const info =
    isEditing && isThruputNetworkId(id)
      ? thruputNetworkInfo(id, wallet.customNetworks)
      : undefined;
  const isReadOnly = isEditing && !isCustomNetworkId(id);
  const initialName = info
    ? networkLabel(t, id as ThruputNetworkId, wallet.customNetworks)
    : "";
  const initialUrl = info?.rpcUrl ?? "";

  const [name, setName] = useState(initialName);
  const [rpcUrl, setRpcUrl] = useState(initialUrl);
  const [isSwitchSelected, setIsSwitchSelected] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  // A failed save shows at the form; a failed removal at Remove.
  const [error, setError] = useState<{ text: string; at: "form" | "remove" }>();
  const [modal, setModal] = useState<Modal>();
  // A result that arrives after the page closed is ignored.
  const isOpen = useRef(true);
  useEffect(
    () => () => {
      isOpen.current = false;
    },
    [],
  );

  if (isEditing && !info)
    return <Navigate to={ROUTES.networkSettings} replace />;

  const parsedUrl = parseThruputRpcUrl(rpcUrl);
  const hasUrlError = rpcUrl.trim() !== "" && !parsedUrl;
  const isDirty = name.trim() !== initialName || parsedUrl !== initialUrl;
  const isValid = name.trim() !== "" && parsedUrl !== null;
  // Each network shows the identity that the wallet pinned for it. After a
  // reset, Futurenet's is the hash that the user confirmed.
  const networkHash =
    id === wallet.network
      ? wallet.networkHash
      : id === ThruputNetwork.FUTURENET
        ? wallet.futurenetHash
        : (wallet.customNetworks.find((item) => item.id === id)?.networkHash ??
          (id in THRUPUT_NETWORKS
            ? THRUPUT_NETWORKS[id as keyof typeof THRUPUT_NETWORKS].networkHash
            : ""));

  // The form opens from the Network page. As Varial's form does, it closes
  // by going back, so Back on the Network page then returns to Settings.
  const close = () => navigate(-1);

  const run = async (
    action: () => Promise<void>,
    at: "form" | "remove" = "form",
  ) => {
    setIsBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (cause) {
      if (!isOpen.current) return;
      if (
        cause instanceof ThruputRequestError &&
        cause.code === UNREACHABLE_CODE
      ) {
        setModal({ type: "unreachable", rpcUrl: parsedUrl ?? rpcUrl });
      } else {
        setModal(undefined);
        setError({ text: errorText(t, cause), at });
      }
    } finally {
      if (isOpen.current) setIsBusy(false);
    }
  };

  // The browser asks for the RPC host in the click, before any other await.
  const requestHost = (url: string) =>
    browser.permissions.request({ origins: [rpcHostPermission(url)] });

  const refreshed = async () => {
    await dispatch(loadThruputWallet());
    if (isOpen.current) close();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValid || !parsedUrl || isBusy) return;
    const isMoving = parsedUrl !== initialUrl;
    const permission = !isEditing || isMoving ? requestHost(parsedUrl) : null;
    void run(async () => {
      if (permission && !(await permission)) {
        if (isOpen.current)
          setError({
            text: isEditing
              ? t("Allow access to this RPC to save the network.")
              : t("Allow access to this RPC to add the network."),
            at: "form",
          });
        return;
      }
      if (isEditing) {
        await thruputRequest(ThruputUiAction.EDIT_NETWORK, {
          network: id,
          name: name.trim(),
          rpcUrl: parsedUrl,
        });
        await refreshed();
        return;
      }
      const probe = await thruputRequest(ThruputUiAction.PROBE_NETWORK, {
        rpcUrl: parsedUrl,
      });
      if (isOpen.current)
        setModal({ type: "identity", probe: { name: name.trim(), ...probe } });
    });
  };

  const add = (probe: Probe) =>
    run(async () => {
      await thruputRequest(ThruputUiAction.ADD_NETWORK, {
        ...probe,
        select: isSwitchSelected,
      });
      await refreshed();
    });

  const remove = () =>
    run(async () => {
      await thruputRequest(ThruputUiAction.REMOVE_NETWORK, { network: id });
      await refreshed();
    }, "remove");

  const gotIt = (
    <Button
      size="md"
      type="button"
      isFullWidth
      variant="tertiary"
      onClick={() => setModal(undefined)}
    >
      {t("Got it")}
    </Button>
  );

  const renderModal = () => {
    switch (modal?.type) {
      case "in-use":
        return (
          <NetworkModal buttonComponent={gotIt}>
            <div>
              <div className="NetworkForm__modal__title">
                {t("Network is in use")}
              </div>
              <div className="NetworkForm__modal__body">
                {t("Please select a different network before removing it.")}
              </div>
            </div>
          </NetworkModal>
        );
      case "remove":
        return (
          <NetworkModal
            isConfirmation
            buttonComponent={
              <div className="NetworkForm__removal-buttons">
                <Button
                  size="md"
                  isFullWidth
                  type="button"
                  variant="secondary"
                  disabled={isBusy}
                  onClick={() => setModal(undefined)}
                >
                  {t("Cancel")}
                </Button>
                <div className="NetworkForm__remove-button">
                  <Button
                    data-testid="thruput-network-remove-confirm"
                    size="md"
                    isFullWidth
                    variant="primary"
                    type="button"
                    isLoading={isBusy}
                    disabled={isBusy}
                    onClick={remove}
                  >
                    {t("Remove")}
                  </Button>
                </div>
              </div>
            }
          >
            <div>
              <div className="NetworkForm__modal__title">
                {t("Confirm removing Network")}
              </div>
              <div className="NetworkForm__modal__body">
                {`${t("Are you sure you want to remove this network?")} ${t(
                  "You will have to re-add it if you want to use it again.",
                )}`}
              </div>
            </div>
          </NetworkModal>
        );
      case "unreachable":
        return (
          <NetworkModal buttonComponent={gotIt}>
            <div>
              <div className="NetworkForm__modal__title">
                {t("CONNECTION ERROR")}
              </div>
              <div className="NetworkForm__modal__body">
                {t("Unable to connect to")} <em>{modal.rpcUrl}</em>
              </div>
              <div className="NetworkForm__modal__body">
                {`${t(
                  "Please check if the network information is correct and try again.",
                )} ${t("Alternatively, this network may not be operational.")}`}
              </div>
            </div>
          </NetworkModal>
        );
      case "identity":
        return (
          <NetworkModal
            isConfirmation
            buttonComponent={
              <div className="NetworkForm__removal-buttons">
                <Button
                  size="md"
                  isFullWidth
                  type="button"
                  variant="secondary"
                  disabled={isBusy}
                  onClick={() => setModal(undefined)}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  data-testid="thruput-network-identity-confirm"
                  size="md"
                  isFullWidth
                  variant="primary"
                  type="button"
                  isLoading={isBusy}
                  disabled={isBusy}
                  onClick={() => add(modal.probe)}
                >
                  {t("Add network")}
                </Button>
              </div>
            }
          >
            <div data-testid="thruput-network-identity">
              <div className="NetworkForm__modal__title">
                {t("Confirm network identity")}
              </div>
              <div className="NetworkForm__modal__body">
                {t(
                  "Check that this is the network you expect. The wallet uses only this network identity for this RPC.",
                )}
              </div>
              <div className="NetworkForm__modal__body ThruputNetworkForm__identity">
                <div>{modal.probe.name}</div>
                <div>{modal.probe.rpcUrl}</div>
                <div data-testid="thruput-probed-hash">
                  {modal.probe.networkHash}
                </div>
              </div>
            </div>
          </NetworkModal>
        );
      default:
        return null;
    }
  };

  return (
    <React.Fragment>
      <SubviewHeader
        title={isEditing ? t("Network settings") : t("Add custom network")}
        customBackAction={close}
      />
      <form
        className="View__contentAndFooterWrapper"
        data-testid="thruput-network-form"
        onSubmit={submit}
      >
        <View.Content hasNoTopPadding>
          <div className="NetworkForm__form">
            {renderModal()}
            <Input
              id="thruput-network-name"
              fieldSize="md"
              label={t("Name")}
              placeholder={t("Enter network name")}
              value={name}
              maxLength={MAX_CUSTOM_NETWORK_NAME}
              disabled={isReadOnly || isBusy}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
            <Input
              id="thruput-network-rpc"
              fieldSize="md"
              label={t("RPC URL")}
              placeholder={LOCALNET_PRESET_URL}
              value={rpcUrl}
              disabled={isReadOnly || isBusy}
              autoComplete="off"
              spellCheck={false}
              error={
                hasUrlError
                  ? t(
                      "Use https, or http for a node on this computer (localhost or 127.0.0.1).",
                    )
                  : error?.at === "form"
                    ? error.text
                    : undefined
              }
              onChange={(event) => setRpcUrl(event.target.value)}
            />
            {isEditing ? (
              <Input
                id="thruput-network-identity"
                data-testid="thruput-network-hash"
                fieldSize="md"
                label={t("Network identity")}
                value={networkHash}
                disabled
                readOnly
                copyButton={{ position: "right" }}
              />
            ) : null}
            {info?.explorerUrl ? (
              <Input
                id="thruput-network-explorer"
                fieldSize="md"
                label={t("Explorer URL")}
                value={info.explorerUrl}
                disabled
                readOnly
              />
            ) : null}
            {info?.faucetUrl ? (
              <Input
                id="thruput-network-faucet"
                fieldSize="md"
                label={t("Faucet URL")}
                value={info.faucetUrl}
                disabled
                readOnly
              />
            ) : null}
            {isEditing && !isReadOnly ? (
              <div className="NetworkForm__remove-wrapper">
                <PillButton
                  type="button"
                  data-testid="thruput-network-remove"
                  onClick={() =>
                    setModal({
                      type: id === wallet.network ? "in-use" : "remove",
                    })
                  }
                >
                  {t("Remove")}
                </PillButton>
              </div>
            ) : null}
            {error?.at === "remove" ? (
              <div className="ThruputNetworkForm__error" role="alert">
                {error.text}
              </div>
            ) : null}
            {!isEditing ? (
              <Checkbox
                fieldSize="md"
                id="thruput-network-switch"
                label={t("Switch to this network")}
                checked={isSwitchSelected}
                disabled={isBusy}
                onChange={(event) => setIsSwitchSelected(event.target.checked)}
              />
            ) : null}
          </div>
        </View.Content>
        {isReadOnly ? null : (
          <View.Footer isInline>
            {isEditing ? (
              <div className="NetworkForm__editing-buttons">
                <Button
                  size="md"
                  type="button"
                  variant="secondary"
                  isFullWidth
                  onClick={close}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  data-testid="thruput-network-save"
                  size="md"
                  variant="primary"
                  type="submit"
                  isFullWidth
                  isLoading={isBusy}
                  disabled={!isValid || !isDirty || isBusy}
                >
                  {t("Save")}
                </Button>
              </div>
            ) : (
              <div className="NetworkForm__add-button">
                <Button
                  data-testid="thruput-network-add"
                  size="md"
                  variant="primary"
                  type="submit"
                  isFullWidth
                  isLoading={isBusy}
                  disabled={!isValid || isBusy}
                >
                  {t("Add network")}
                </Button>
              </div>
            )}
          </View.Footer>
        )}
      </form>
    </React.Fragment>
  );
};
