import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { thruputRequest } from "popup/helpers/thruput";
import { ThruputUiAction } from "thruput/types";
import { ThruputNetwork } from "thruput/networks";
import type { SwapDeployment, SwapInfo, SwapQuote } from "thruput/swap/types";
import { Swap } from "../Swap";

jest.mock("popup/helpers/thruput");
const request = jest.mocked(thruputRequest);
const hex = (value: string) => `0x${value.repeat(64)}`;
const account = hex("9");
const pool: SwapDeployment = {
  version: 1,
  network: ThruputNetwork.LOCALNET,
  networkHash: "0".repeat(64),
  factory: hex("1"),
  router: hex("2"),
  handler: hex("3"),
  driver: hex("4"),
  tokens: [
    { address: hex("5"), symbol: "A", decimals: 2 },
    { address: hex("6"), symbol: "B", decimals: 2 },
  ],
};
const second: SwapDeployment = {
  ...pool,
  handler: hex("a"),
  driver: hex("b"),
  tokens: [pool.tokens[0], { address: hex("7"), symbol: "C", decimals: 2 }],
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
  tokenIn = hex("5"),
  tokenOut = hex("6"),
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
      id: `2-${hex("6")}`,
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
      expect.objectContaining({ id: `2-${hex("6")}` }),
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
      target: { value: hex("7") },
    });
    fireEvent.change(screen.getByLabelText("You pay"), {
      target: { value: "2" },
    });
    await advance(250);
    expect(request).toHaveBeenCalledWith(
      ThruputUiAction.SWAP_QUOTE,
      expect.objectContaining({ tokenIn: hex("5"), tokenOut: hex("7") }),
    );
    expect(screen.getByLabelText("You receive")).toHaveValue("1.99");
    const count = request.mock.calls.filter(
      ([action]) => action === ThruputUiAction.SWAP_QUOTE,
    ).length;
    fireEvent.change(screen.getByLabelText("Pay asset"), {
      target: { value: hex("6") },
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
