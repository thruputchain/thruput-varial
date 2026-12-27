import type { TFunction } from "i18next";

import { requireThruputCompatibility } from "background/thruput/network";
import { ThruputRequestError } from "popup/helpers/thruput";
import en from "popup/locales/en/translation.json";
import pt from "popup/locales/pt/translation.json";

import { errorText, NETWORK_CHANGED_CODE } from "../helpers";

const t = ((key: string) => key) as unknown as TFunction;

describe("Thruput error text", () => {
  it("explains why a token can be tracked but cannot be sent", () => {
    const text = errorText(
      t,
      new ThruputRequestError(-32603, "ERC20 balance unavailable"),
    );
    expect(text).toContain("Send requires ERC20");
    expect(en).toHaveProperty([text]);
    expect(pt).toHaveProperty([text]);
  });

  it("translates the error for an RPC that is too old", async () => {
    const error = (await requireThruputCompatibility({
      getVersionInfo: async () => ({
        wireFormat: "12.1.0",
        implementation: "fixture",
        supportedMethods: [],
      }),
    }).catch((cause: unknown) => cause)) as { code: number; message: string };
    const text = errorText(
      t,
      new ThruputRequestError(error.code, error.message),
    );
    expect(text).toBe(
      "This Thruput endpoint needs an update before it can be used with this wallet.",
    );
    expect(pt).toHaveProperty([text]);
  });

  it("uses fixed text for each error code, never the raw message", () => {
    const secret = "internal detail";
    expect(errorText(t, new ThruputRequestError(4001, secret))).toBe(
      "The request was canceled.",
    );
    expect(
      errorText(t, new ThruputRequestError(NETWORK_CHANGED_CODE, secret)),
    ).toBe("The Thruput network changed. Check the network and try again.");
    expect(errorText(t, new ThruputRequestError(-32603, secret))).toBe(
      "Wallet request failed",
    );
    expect(errorText(t, new Error(secret))).toBe("Wallet request failed");
  });
});

describe("translation values", () => {
  it.each([
    ["en", en],
    ["pt", pt],
  ])("has no empty labels in %s", (_language, bundle) => {
    expect(
      Object.entries(bundle).filter(([, value]) => !String(value).trim()),
    ).toEqual([]);
  });
});
