import React, { useState, type FormEvent } from "react";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { Button, Input, Notification, Select } from "@stellar/design-system";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { loadThruputWallet } from "popup/ducks/thruput";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

enum ImportFormat {
  PROTOTYPE = "thruput-prototype-v1",
  SEED = "thruput-seed-v1",
}

/**
 * Imports a key from an older Thruput prototype wallet. The Wallets sheet
 * opens this screen from Add wallet.
 */
export const ThruputImportAccount = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const [format, setFormat] = useState(ImportFormat.PROTOTYPE);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [isComplete, setIsComplete] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;
    const form = new FormData(event.currentTarget);
    event.currentTarget.reset();
    setIsBusy(true);
    setError("");
    setIsComplete(false);
    try {
      const password = String(form.get("password") ?? "");
      const material = String(form.get("material") ?? "");
      await thruputRequest(
        ThruputUiAction.IMPORT,
        format === ImportFormat.PROTOTYPE
          ? {
              kind: format,
              password,
              mnemonic: material,
              index: Number(form.get("index")),
            }
          : { kind: format, password, seed: material },
      );
      await dispatch(loadThruputWallet());
      setIsComplete(true);
    } catch {
      setError(
        t(
          "Import failed. Check the recovery material, account index, and wallet password.",
        ),
      );
    } finally {
      setIsBusy(false);
    }
  };

  const materialLabel =
    format === ImportFormat.PROTOTYPE
      ? t("Prototype recovery phrase")
      : t("Raw private-key seed");

  return (
    <>
      <SubviewHeader title={t("Import account")} />
      <View.Content>
        <form className="ThruputForm" onSubmit={submit}>
          <div className="ThruputForm__note">
            {t(
              "Keep the original prototype backup. Imported accounts are not recovered by this wallet's main recovery phrase.",
            )}
          </div>
          {error ? <Notification variant="error" title={error} /> : null}
          {isComplete ? (
            <Notification
              variant="success"
              title={t("Account imported. Select it from the account list.")}
            />
          ) : null}
          <Select
            id="thruput-import-format"
            fieldSize="md"
            label={t("Recovery format")}
            value={format}
            disabled={isBusy}
            onChange={(event) => setFormat(event.target.value as ImportFormat)}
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
            label={materialLabel}
            type="password"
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
            label={t("Wallet password")}
            type="password"
            required
            disabled={isBusy}
            autoComplete="current-password"
          />
          <Button
            type="submit"
            size="md"
            variant="secondary"
            isRounded
            isLoading={isBusy}
            disabled={isBusy}
          >
            {t("Import account")}
          </Button>
        </form>
      </View.Content>
    </>
  );
};
