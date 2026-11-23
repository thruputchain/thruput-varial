import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { toBase58 } from "@thruputchain/client";

import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";

import { AddNetworkSheet } from "../AddNetworkSheet";

jest.mock("webextension-polyfill", () => ({
  permissions: { request: jest.fn(async () => true) },
}));
jest.mock("popup/helpers/thruput", () => ({
  ...jest.requireActual("popup/helpers/thruput"),
  thruputRequest: jest.fn(),
}));

const request = jest.mocked(thruputRequest);
const rpcUrl = "http://127.0.0.1:19545";
const networkHash = toBase58(new Uint8Array(32).fill(5));

const sheet = (isOpen: boolean) => (
  <AddNetworkSheet
    isOpen={isOpen}
    onClose={() => {}}
    onAdded={async () => {}}
  />
);

describe("AddNetworkSheet", () => {
  it("ignores a probe that finishes after the sheet opened again", async () => {
    let finishProbe: (value: unknown) => void = () => {};
    request.mockImplementation((action) =>
      action === ThruputUiAction.PROBE_NETWORK
        ? new Promise((resolve) => {
            finishProbe = resolve;
          })
        : Promise.resolve(null),
    );
    const { rerender } = render(sheet(true));
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Local" },
    });
    fireEvent.change(screen.getByLabelText("RPC URL"), {
      target: { value: rpcUrl },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith(ThruputUiAction.PROBE_NETWORK, {
      rpcUrl,
    });

    rerender(sheet(false));
    rerender(sheet(true));
    await act(async () => finishProbe({ rpcUrl, networkHash }));

    expect(screen.queryByTestId("thruput-probed-hash")).not.toBeInTheDocument();
    expect(screen.getByLabelText("RPC URL")).toHaveValue("");
  });
});
