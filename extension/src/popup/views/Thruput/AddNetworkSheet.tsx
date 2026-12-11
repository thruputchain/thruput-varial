import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Notification } from "@stellar/design-system";
import browser from "webextension-polyfill";

import { SlideupModal } from "popup/components/SlideupModal";
import { SheetLayout } from "popup/components/SheetLayout";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { thruputRequest } from "popup/helpers/thruput";
import {
  LOCALNET_PRESET_URL,
  MAX_CUSTOM_NETWORK_NAME,
  parseThruputRpcUrl,
  rpcHostPermission,
} from "thruput/networks";
import { ThruputUiAction } from "thruput/types";

import { errorText } from "./helpers";

interface AddNetworkSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onAdded: () => Promise<void>;
}

const FORM_ID = "thruput-add-network";

interface Probe {
  name: string;
  rpcUrl: string;
  networkHash: string;
}

/**
 * Adds a custom Thruput network in two steps. First the wallet reads the
 * network hash from the RPC. Then the user confirms it, and the wallet pins it.
 */
export const AddNetworkSheet = ({
  isOpen,
  onClose,
  onAdded,
}: AddNetworkSheetProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [rpcUrl, setRpcUrl] = useState("");
  const [probe, setProbe] = useState<Probe>();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  // Each opening and each request is a new attempt. A result from an older
  // attempt, for example from before the sheet was closed, is ignored.
  const attempt = useRef(0);

  const parsedUrl = parseThruputRpcUrl(rpcUrl);
  const hasUrlError = rpcUrl.trim() !== "" && !parsedUrl;

  // Start empty each time the sheet opens. Resetting on close would blank the
  // form while the sheet slides out.
  useEffect(() => {
    if (!isOpen) return;
    attempt.current += 1;
    setName("");
    setRpcUrl("");
    setProbe(undefined);
    setError("");
    setIsBusy(false);
  }, [isOpen]);

  const run = async (action: (isCurrent: () => boolean) => Promise<void>) => {
    attempt.current += 1;
    const current = attempt.current;
    const isCurrent = () => attempt.current === current;
    setIsBusy(true);
    setError("");
    try {
      await action(isCurrent);
    } catch (cause) {
      if (isCurrent()) setError(errorText(t, cause));
    } finally {
      if (isCurrent()) setIsBusy(false);
    }
  };

  // The permission request must run in the click, before any other await.
  const check = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!parsedUrl) return;
    const permission = browser.permissions.request({
      origins: [rpcHostPermission(parsedUrl)],
    });
    void run(async (isCurrent) => {
      if (!(await permission)) {
        if (isCurrent())
          setError(t("Allow access to this RPC to add the network."));
        return;
      }
      const result = await thruputRequest(ThruputUiAction.PROBE_NETWORK, {
        rpcUrl: parsedUrl,
      });
      if (isCurrent()) setProbe({ name: name.trim(), ...result });
    });
  };

  const add = () =>
    run(async (isCurrent) => {
      if (!probe) return;
      await thruputRequest(ThruputUiAction.ADD_NETWORK, {
        ...probe,
        select: true,
      });
      await onAdded();
      if (isCurrent()) onClose();
    });

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Custom network")}
    >
      <SheetLayout
        data-testid="ThruputAddNetworkSheet"
        header={
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={t("Custom network")}
            onClose={onClose}
          />
        }
        footer={
          probe ? (
            <div className="ThruputForm__actions">
              <Button
                size="lg"
                variant="secondary"
                isFullWidth
                isRounded
                isLoading={isBusy}
                disabled={isBusy}
                onClick={add}
              >
                {t("Add network")}
              </Button>
              <Button
                size="md"
                variant="tertiary"
                isFullWidth
                disabled={isBusy}
                onClick={() => setProbe(undefined)}
              >
                {t("Back")}
              </Button>
            </div>
          ) : (
            <Button
              type="submit"
              form={FORM_ID}
              size="lg"
              variant="secondary"
              isFullWidth
              isRounded
              isLoading={isBusy}
              disabled={isBusy || !name.trim() || !parsedUrl}
            >
              {t("Continue")}
            </Button>
          )
        }
      >
        {probe ? (
          <div className="ThruputForm">
            {error ? <Notification variant="error" title={error} /> : null}
            <div className="ThruputForm__note">
              {t(
                "Check that this is the network you expect. The wallet uses only this network identity for this RPC.",
              )}
            </div>
            <dl className="ThruputDetails">
              <dt>{t("Name")}</dt>
              <dd>{probe.name}</dd>
              <dt>{t("RPC URL")}</dt>
              <dd>{probe.rpcUrl}</dd>
              <dt>{t("Network identity")}</dt>
              <dd data-testid="thruput-probed-hash">{probe.networkHash}</dd>
            </dl>
          </div>
        ) : (
          <form id={FORM_ID} className="ThruputForm" onSubmit={check}>
            {error ? <Notification variant="error" title={error} /> : null}
            <Input
              id="thruput-network-name"
              fieldSize="md"
              label={t("Name")}
              value={name}
              maxLength={MAX_CUSTOM_NETWORK_NAME}
              disabled={isBusy}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
            <Input
              id="thruput-network-rpc"
              fieldSize="md"
              label={t("RPC URL")}
              placeholder={LOCALNET_PRESET_URL}
              value={rpcUrl}
              disabled={isBusy}
              autoComplete="off"
              spellCheck={false}
              error={
                hasUrlError
                  ? t(
                      "Use https, or http for a node on this computer (localhost or 127.0.0.1).",
                    )
                  : undefined
              }
              onChange={(event) => setRpcUrl(event.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="tertiary"
              disabled={isBusy}
              onClick={() => {
                setName(t("Localnet"));
                setRpcUrl(LOCALNET_PRESET_URL);
              }}
            >
              {t("Use a local node")}
            </Button>
          </form>
        )}
      </SheetLayout>
    </SlideupModal>
  );
};
