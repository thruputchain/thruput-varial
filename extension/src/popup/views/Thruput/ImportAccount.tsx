import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Button,
  Checkbox,
  Icon,
  Input,
  Notification,
  Select,
} from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { FormRows } from "popup/basics/Forms";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { ROUTES } from "popup/constants/routes";
import { loadThruputWallet } from "popup/ducks/thruput";
import { navigateTo } from "popup/helpers/navigate";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

import "popup/views/AddAccount/ImportAccount/styles.scss";

enum ImportFormat {
  PROTOTYPE = "thruput-prototype-v1",
  SEED = "thruput-seed-v1",
}

/**
 * Imports a key from an older Thruput prototype wallet. It has the layout of
 * Varial's Import Stellar Secret Key screen. The form is uncontrolled and
 * cleared on submit, so the recovery material is never kept in React state.
 */
export const ThruputImportAccount = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [format, setFormat] = useState(ImportFormat.PROTOTYPE);
  const [isReady, setIsReady] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const checkReady = () => setIsReady(!!form.current?.checkValidity());
  // A format has its own fields. Check them after React shows them.
  useEffect(() => {
    setIsReady(!!form.current?.checkValidity());
  }, [format]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;
    const fields = event.currentTarget.elements;
    const value = (name: string) =>
      (fields.namedItem(name) as HTMLInputElement | null)?.value ?? "";
    const password = value("password");
    const material = value("material");
    const index = Number(value("index"));
    event.currentTarget.reset();
    setIsReady(false);
    setIsBusy(true);
    setError("");
    let publicKey: string;
    try {
      ({ publicKey } = await thruputRequest(
        ThruputUiAction.IMPORT,
        format === ImportFormat.PROTOTYPE
          ? {
              kind: format,
              password,
              mnemonic: material,
              index,
            }
          : { kind: format, password, seed: material },
      ));
    } catch {
      setError(
        t(
          "Import failed. Check the recovery material, account index, and wallet password.",
        ),
      );
      setIsBusy(false);
      return;
    }
    // The account is imported. As in Varial, Home opens on it. If it cannot
    // be selected, Home opens on the selected account, and the list has it.
    try {
      const state = await dispatch(loadThruputWallet()).unwrap();
      const imported = state.accounts.find(
        (item) => item.stellarPublicKey === publicKey,
      );
      if (imported)
        await thruputRequest(ThruputUiAction.SELECT_ACCOUNT, {
          account: imported.address,
        });
    } catch {
      // Home loads the wallet again.
    }
    await dispatch(loadThruputWallet());
    navigateTo(ROUTES.account, navigate);
  };

  const materialLabel =
    format === ImportFormat.PROTOTYPE
      ? t("Prototype recovery phrase")
      : t("Raw private-key seed");

  return (
    <>
      <SubviewHeader title={t("Import Thruput Prototype Account")} />
      <form
        ref={form}
        className="View__contentAndFooterWrapper"
        onSubmit={submit}
        onInput={checkReady}
        onChange={checkReady}
      >
        <View.Content>
          <div className="ImportAccount__warning-block">
            <Notification
              variant="warning"
              icon={<Icon.InfoOctagon />}
              title={t("Read before importing your key")}
            >
              {t(
                "Keep the original prototype backup. Imported accounts are not recovered by this wallet's main recovery phrase.",
              )}
            </Notification>
          </div>
          <FormRows>
            <Select
              id="thruput-import-format"
              fieldSize="md"
              aria-label={t("Recovery format")}
              value={format}
              disabled={isBusy}
              onChange={(event) => {
                setFormat(event.target.value as ImportFormat);
                setError("");
              }}
            >
              <option value={ImportFormat.PROTOTYPE}>
                {t("Prototype recovery phrase")}
              </option>
              <option value={ImportFormat.SEED}>
                {t("Raw private-key seed")}
              </option>
            </Select>
            <Input
              id="thruput-import-material"
              name="material"
              fieldSize="md"
              type="password"
              placeholder={materialLabel}
              aria-label={materialLabel}
              required
              disabled={isBusy}
              autoComplete="off"
              spellCheck={false}
            />
            {format === ImportFormat.PROTOTYPE ? (
              <Input
                id="thruput-import-index"
                name="index"
                fieldSize="md"
                label={t("Prototype account index (starts at zero)")}
                type="number"
                required
                min={0}
                max={2147483647}
                defaultValue={0}
                disabled={isBusy}
              />
            ) : null}
            <Input
              id="thruput-import-password"
              name="password"
              fieldSize="md"
              type="password"
              placeholder={t("Enter password")}
              aria-label={t("Wallet password")}
              required
              disabled={isBusy}
              autoComplete="current-password"
              error={error || undefined}
            />
            <Checkbox
              id="thruput-import-authorization"
              name="authorization"
              fieldSize="md"
              required
              disabled={isBusy}
              label={t("I’m aware Varial can’t recover the imported account")}
            />
          </FormRows>
        </View.Content>
        <View.Footer isInline>
          <Button
            type="button"
            size="lg"
            isFullWidth
            isRounded
            variant="secondary"
            onClick={() => navigateTo(ROUTES.account, navigate)}
          >
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            size="lg"
            isFullWidth
            isRounded
            variant="primary"
            isLoading={isBusy}
            disabled={isBusy || !isReady}
            data-testid="thruput-import-button"
          >
            {t("Import")}
          </Button>
        </View.Footer>
      </form>
    </>
  );
};
