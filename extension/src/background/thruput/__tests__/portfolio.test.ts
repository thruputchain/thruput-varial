import { TokenMetadata } from "@thruputchain/client/contracts";
import { CxsWriter } from "@thruputchain/protocol";
import { loadThruputToken } from "../portfolio";

const address = "11111111111111111111111111111113";
type Client = Parameters<typeof loadThruputToken>[0];

function returned(value: string | bigint | null) {
  const writer = new CxsWriter();
  if (value === null) writer.writeBool(false);
  else if (typeof value === "string") writer.writeString(value, 32);
  else writer.writeUint32(value);
  return { output: { result: "return", returnData: writer.finish() } };
}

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

it("keeps valid ERC20 decimals when optional symbol enrichment fails", async () => {
  const writer = new CxsWriter();
  writer.writeBool(true);
  writer.writeUint32(6n);
  const simulateInvocation = jest
    .fn()
    .mockResolvedValueOnce(returned(null))
    .mockResolvedValueOnce({
      output: { result: "return", returnData: writer.finish() },
    })
    .mockRejectedValue(new Error("RPC unavailable"));
  await expect(
    loadThruputToken({ simulateInvocation } as unknown as Client, address),
  ).resolves.toEqual({ address, symbol: "TOKEN", decimals: 6 });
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
