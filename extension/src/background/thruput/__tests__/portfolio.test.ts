import { ERC20, Token, TokenMetadata } from "@thruputchain/client/contracts";
import { CxsWriter } from "@thruputchain/protocol";
import {
  loadThruputPortfolio,
  loadThruputToken,
  prepareThruputTransfer,
} from "../portfolio";

const address = "11111111111111111111111111111113";
type Client = Parameters<typeof loadThruputToken>[0];

function returned(value: string | bigint | null) {
  const writer = new CxsWriter();
  if (value === null) writer.writeBool(false);
  else if (typeof value === "string") writer.writeString(value, 32);
  else writer.writeUint32(value);
  return { output: { result: "return", returnData: writer.finish() } };
}

it("reads a Token balance when the ERC20 view faults", async () => {
  const writer = new CxsWriter();
  writer.writeInt128(42n);
  const simulateInvocation = jest
    .fn()
    .mockResolvedValueOnce({ output: { result: "fault" } })
    .mockResolvedValueOnce({
      output: { result: "return", returnData: writer.finish() },
    });
  const token = { address, symbol: "TOK", decimals: 0 };
  const balances = await loadThruputPortfolio(
    { simulateInvocation } as unknown as Client,
    "11111111111111111111111111111112",
    [token],
  );
  expect(balances).toEqual([{ ...token, balance: "42" }]);
  expect(
    simulateInvocation.mock.calls.map(([call]) => call.entrypoint),
  ).toEqual([
    ERC20.v0_1.getBalanceOf.entrypoint,
    Token.v0_1.getBalanceOf.entrypoint,
  ]);
});

it("uses individual views and retries null ERC20 fields with Token", async () => {
  const simulateInvocation = jest
    .fn()
    .mockResolvedValueOnce(returned(null))
    .mockResolvedValueOnce(returned(null))
    .mockResolvedValueOnce(returned("NEW"))
    .mockResolvedValueOnce(returned(0n));
  await expect(
    loadThruputToken({ simulateInvocation } as unknown as Client, address),
  ).resolves.toEqual({ address, symbol: "NEW", decimals: 0 });
  expect(simulateInvocation.mock.calls[2][0].entrypoint).toEqual(
    TokenMetadata.v0_1.symbol.entrypoint,
  );
});

it("keeps ERC20 decimals and the default label for a missing symbol", async () => {
  const writer = new CxsWriter();
  writer.writeBool(true);
  writer.writeUint32(6n);
  const simulateInvocation = jest
    .fn()
    .mockResolvedValueOnce(returned(null))
    .mockResolvedValueOnce({
      output: { result: "return", returnData: writer.finish() },
    })
    .mockResolvedValueOnce(returned("OTHER"))
    .mockResolvedValueOnce(returned(9n));
  await expect(
    loadThruputToken({ simulateInvocation } as unknown as Client, address),
  ).resolves.toEqual({ address, symbol: "TOKEN", decimals: 6 });
  expect(simulateInvocation).toHaveBeenCalledTimes(2);
});

it("stops before preparing an ERC20 send for a Token-only asset", async () => {
  const simulateInvocation = jest.fn().mockResolvedValue({
    output: { result: "fault" },
  });
  await expect(
    prepareThruputTransfer(
      { simulateInvocation } as unknown as Client,
      { address, publicKey: address, nonce: "0" },
      { address, symbol: "TOK", decimals: 0 },
      "11111111111111111111111111111112",
      "1",
    ),
  ).rejects.toThrow("ERC20 balance unavailable");
});

it("does not retry unsupported responses", async () => {
  const simulateInvocation = jest.fn().mockResolvedValue({
    output: { unsupported: true, raw: {} },
  });
  await expect(
    loadThruputToken({ simulateInvocation } as unknown as Client, address),
  ).rejects.toThrow("Token metadata unavailable");
  expect(simulateInvocation).toHaveBeenCalledTimes(2);
});
