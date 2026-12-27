import { TokenMetadata } from "@thruputchain/client/contracts";
import { loadThruputToken } from "../portfolio";

const address = "11111111111111111111111111111113";
type Client = Parameters<typeof loadThruputToken>[0];

it("reads both Token fields when an ERC20 metadata method is absent", async () => {
  const readViews = jest
    .fn()
    .mockResolvedValueOnce({
      results: [{ kind: "return", value: "OLD" }, { kind: "abort" }],
    })
    .mockResolvedValueOnce({
      results: [
        { kind: "return", value: "NEW" },
        { kind: "return", value: 0n },
      ],
    });
  await expect(
    loadThruputToken({ readViews } as unknown as Client, address),
  ).resolves.toEqual({ address, symbol: "NEW", decimals: 0 });
  expect(readViews.mock.calls[1][0].calls[0].request.entrypoint).toEqual(
    TokenMetadata.v0_1.symbol.entrypoint,
  );
});

it("does not hide an unsupported response with a second metadata request", async () => {
  const readViews = jest.fn().mockResolvedValue({
    results: [{ kind: "fault" }, { kind: "unsupported" }],
  });
  await expect(
    loadThruputToken({ readViews } as unknown as Client, address),
  ).rejects.toThrow("Token metadata unavailable");
  expect(readViews).toHaveBeenCalledTimes(1);
});
