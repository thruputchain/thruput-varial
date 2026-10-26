import React from "react";
import { toBase58 } from "@thruputchain/client";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";
import { ThruputNetwork } from "thruput/networks";
import type { SwapDeployment, SwapInfo, SwapQuote } from "thruput/swap/types";
import { Swap } from "../Swap";

jest.mock("popup/helpers/thruput");
const request = jest.mocked(thruputRequest);
const identifier = (value: string) =>
  toBase58(new Uint8Array(32).fill(parseInt(value.repeat(2), 16)));
const account = identifier("9");
const pool: SwapDeployment = {
  version: 1,
  network: ThruputNetwork.LOCALNET,
  networkHash: "1".repeat(32),
  factory: identifier("1"),
  router: identifier("2"),
  handler: identifier("3"),
  driver: identifier("4"),
  tokens: [
    { address: identifier("5"), symbol: "A", decimals: 2 },
    { address: identifier("6"), symbol: "B", decimals: 2 },
  ],
};
const second: SwapDeployment = {
  ...pool,
  handler: identifier("a"),
  driver: identifier("b"),
  tokens: [
    pool.tokens[0],
    { address: identifier("7"), symbol: "C", decimals: 2 },
  ],
};
const info: SwapInfo = {
  pools: [pool, second].map((deployment) => ({
    deployment,
    balances: ["10000", "10000"],
  })),
  records: [],
};
const quote = (
  amount: string,
  tokenIn = identifier("5"),
  tokenOut = identifier("6"),
): SwapQuote => {
  const deployment = info.pools.find(
    (entry) =>
      entry.deployment.tokens.some((token) => token.address === tokenIn) &&
      entry.deployment.tokens.some((token) => token.address === tokenOut),
  )!.deployment;
  const raw = BigInt(Number(amount) * 100);
  return {
    id: `${amount}-${tokenOut}`,
    account,
    deployment,
    inputIndex: deployment.tokens[0].address === tokenIn ? 0 : 1,
    amountIn: raw.toString(),
    amountOut: ((raw * 997n) / 1000n).toString(),
    minimumOut: ((raw * 99n) / 100n).toString(),
    allowance: "0",
    allowanceIncrease: raw.toString(),
    priceImpactBps: "30",
    slippageBps: 50,
    expiresAt: Date.now() + 30000,
  };
};
const backend = async (
  action: ThruputUiAction,
  fields?: Record<string, unknown>,
) => {
  if (action === ThruputUiAction.SWAP_INFO) return info;
  if (action === ThruputUiAction.SWAP_QUOTE)
    return quote(
      String(fields!.amount),
      String(fields!.tokenIn),
      String(fields!.tokenOut),
    );
  return null;
};
const advance = (time: number) =>
  act(async () => {
    jest.advanceTimersByTime(time);
  });
const mount = () =>
  act(async () => {
    render(<Swap account={account} onChanged={async () => {}} />);
  });
beforeEach(() => {
  jest.useFakeTimers();
  request.mockReset();
  request.mockImplementation(backend);
});
afterEach(() => {
  jest.useRealTimers();
});

describe("live native swap form", () => {
  it("clears a recovered refresh failure without clearing action errors", async () => {
    request.mockRejectedValueOnce(new Error("Offline"));
    await mount();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Swap data could not be loaded",
    );
    await advance(3000);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    request.mockImplementation(async (action, fields) => {
      if (action === ThruputUiAction.SWAP_CONFIRM)
        throw new Error("Swap request failed");
      return backend(action, fields);
    });
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "1" },
    });
    await advance(250);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Swap" }));
    });
    await advance(3000);
    expect(screen.getByRole("alert")).toHaveTextContent("Swap request failed");
  });
  it("updates output while typing and swaps directly with the displayed quote", async () => {
    await mount();
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "1" },
    });
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
    await advance(250);
    expect(screen.getByLabelText("You receive")).toHaveValue("0.99");
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "2" },
    });
    expect(screen.getByLabelText("You receive")).toHaveValue("");
    await advance(250);
    expect(screen.getByLabelText("You receive")).toHaveValue("1.99");
    const swap = screen.getByRole("button", { name: "Swap" });
    expect(swap).toBeEnabled();
    expect(
      swap.compareDocumentPosition(screen.getByText("Minimum received")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByText("Review swap")).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(swap);
    });
    expect(request).toHaveBeenCalledWith(ThruputUiAction.SWAP_CONFIRM, {
      account,
      id: `2-${identifier("6")}`,
      accepted: true,
    });
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
  });

  it("ignores an older response that finishes after the latest input quote", async () => {
    let resolveOld!: (result: SwapQuote) => void;
    request.mockImplementation((action, fields) =>
      action === ThruputUiAction.SWAP_QUOTE && fields?.amount === "1"
        ? new Promise((accept) => {
            resolveOld = accept;
          })
        : backend(action, fields),
    );
    await mount();
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "1" },
    });
    await advance(250);
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "2" },
    });
    await advance(250);
    await act(async () => {
      resolveOld(quote("1"));
    });
    expect(screen.getByLabelText("You receive")).toHaveValue("1.99");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Swap" }));
    });
    expect(request).toHaveBeenCalledWith(
      ThruputUiAction.SWAP_CONFIRM,
      expect.objectContaining({ id: `2-${identifier("6")}` }),
    );
  });

  it("lists all pool tokens, routes to another pool, and blocks an unpooled pair", async () => {
    await mount();
    expect(
      within(screen.getByLabelText("Receive asset"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["A", "B", "C"]);
    fireEvent.change(screen.getByLabelText("Receive asset"), {
      target: { value: identifier("7") },
    });
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "2" },
    });
    await advance(250);
    expect(request).toHaveBeenCalledWith(
      ThruputUiAction.SWAP_QUOTE,
      expect.objectContaining({
        tokenIn: identifier("5"),
        tokenOut: identifier("7"),
      }),
    );
    expect(screen.getByLabelText("You receive")).toHaveValue("1.99");
    const count = request.mock.calls.filter(
      ([action]) => action === ThruputUiAction.SWAP_QUOTE,
    ).length;
    fireEvent.change(screen.getByLabelText("Pay asset"), {
      target: { value: identifier("6") },
    });
    await advance(250);
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
    expect(
      screen.getByText("No direct pool is available for this pair"),
    ).toBeInTheDocument();
    expect(
      request.mock.calls.filter(
        ([action]) => action === ThruputUiAction.SWAP_QUOTE,
      ),
    ).toHaveLength(count);
  });

  it("refreshes quotes automatically and clears an expired quote while a refresh is stalled", async () => {
    await mount();
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "1" },
    });
    await advance(250);
    request.mockImplementation((action, fields) =>
      action === ThruputUiAction.SWAP_QUOTE
        ? new Promise(() => {})
        : backend(action, fields),
    );
    await advance(10000);
    expect(
      request.mock.calls.filter(
        ([action]) => action === ThruputUiAction.SWAP_QUOTE,
      ),
    ).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
    await advance(20000);
    expect(screen.getByLabelText("You receive")).toHaveValue("");
  });
});
