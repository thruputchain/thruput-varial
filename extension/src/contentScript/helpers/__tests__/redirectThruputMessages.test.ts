import { EXTERNAL_SERVICE_TYPES } from "@shared/constants/services";
import {
  THRUPUT_REQUEST_CHANNEL,
  THRUPUT_RESPONSE_CHANNEL,
} from "thruput/types";

const mockSendMessage = jest.fn();
let mockOnMessage: (message: unknown) => unknown;

jest.mock("webextension-polyfill", () => ({
  runtime: {
    sendMessage: (...args: unknown[]) => mockSendMessage(...args),
    onMessage: {
      addListener: (listener: (message: unknown) => unknown) => {
        mockOnMessage = listener;
      },
    },
  },
}));

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A message from the page itself, as the inpage provider sends it. */
const fromPage = (data: unknown, overrides: Partial<MessageEventInit> = {}) =>
  window.dispatchEvent(
    new MessageEvent("message", {
      data,
      origin: window.location.origin,
      source: window,
      ...overrides,
    }),
  );

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let replies: unknown[];

beforeAll(() => {
  // The listener stays on window for the whole file, as in a real page.
  jest.isolateModules(() => {
    require("../redirectThruputMessages").redirectThruputMessages();
  });
});

beforeEach(() => {
  mockSendMessage.mockReset();
  replies = [];
  jest
    .spyOn(window, "postMessage")
    .mockImplementation((message: unknown) => replies.push(message));
});

afterEach(() => jest.restoreAllMocks());

describe("Thruput content script relay", () => {
  it("forwards a valid request and returns the background result to the page", async () => {
    mockSendMessage.mockResolvedValue({ result: { accounts: [] } });
    fromPage({
      channel: THRUPUT_REQUEST_CHANNEL,
      id: id(1),
      request: { method: "getSession" },
    });
    await flush();
    expect(mockSendMessage).toHaveBeenCalledWith({
      type: EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER,
      id: id(1),
      request: { method: "getSession" },
    });
    expect(replies).toEqual([
      {
        channel: THRUPUT_RESPONSE_CHANNEL,
        id: id(1),
        result: { accounts: [] },
      },
    ]);
  });

  it.each([
    ["another window", { source: null }],
    ["another origin", { origin: "https://evil.example" }],
  ])("ignores a message from %s", async (_name, overrides) => {
    fromPage(
      {
        channel: THRUPUT_REQUEST_CHANNEL,
        id: id(2),
        request: { method: "getSession" },
      },
      overrides,
    );
    await flush();
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(replies).toEqual([]);
  });

  it("ignores other channels and invalid request IDs", async () => {
    fromPage({
      channel: "other",
      id: id(3),
      request: { method: "getSession" },
    });
    fromPage({
      channel: THRUPUT_REQUEST_CHANNEL,
      id: "not-an-id",
      request: { method: "getSession" },
    });
    await flush();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("rejects a malformed request without contacting the background", async () => {
    fromPage({
      channel: THRUPUT_REQUEST_CHANNEL,
      id: id(4),
      request: { method: "signAnything", params: {} },
    });
    await flush();
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(replies).toEqual([
      {
        channel: THRUPUT_RESPONSE_CHANNEL,
        id: id(4),
        error: { code: -32602, message: "Invalid wallet request" },
      },
    ]);
  });

  it("forwards a cancel only for a request that is still active", async () => {
    let finish: (value: unknown) => void = () => {};
    mockSendMessage.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    fromPage({ channel: THRUPUT_REQUEST_CHANNEL, id: id(5), cancel: true });
    await flush();
    expect(mockSendMessage).not.toHaveBeenCalled();

    fromPage({
      channel: THRUPUT_REQUEST_CHANNEL,
      id: id(5),
      request: { method: "connect" },
    });
    mockSendMessage.mockResolvedValue(null);
    fromPage({ channel: THRUPUT_REQUEST_CHANNEL, id: id(5), cancel: true });
    await flush();
    expect(mockSendMessage).toHaveBeenLastCalledWith({
      type: EXTERNAL_SERVICE_TYPES.THRUPUT_CANCEL,
      id: id(5),
    });
    finish({ result: null });
    await flush();
  });

  it("ignores a duplicate request ID while the first is active", async () => {
    let finish: (value: unknown) => void = () => {};
    mockSendMessage.mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const request = {
      channel: THRUPUT_REQUEST_CHANNEL,
      id: id(6),
      request: { method: "getSession" },
    };
    fromPage(request);
    fromPage(request);
    await flush();
    expect(mockSendMessage).toHaveBeenCalledTimes(1);
    finish({ result: null });
    await flush();
  });

  it("reports a disconnected wallet when the background does not answer", async () => {
    mockSendMessage.mockRejectedValue(
      new Error("Extension context invalidated"),
    );
    fromPage({
      channel: THRUPUT_REQUEST_CHANNEL,
      id: id(7),
      request: { method: "getSession" },
    });
    await flush();
    expect(replies).toEqual([
      {
        channel: THRUPUT_RESPONSE_CHANNEL,
        id: id(7),
        error: { code: 4900, message: "Wallet disconnected" },
      },
    ]);
  });

  it("relays session changes from the background to the page", async () => {
    const change = { networkHash: "1".repeat(32), accounts: [] };
    await expect(
      mockOnMessage({ type: EXTERNAL_SERVICE_TYPES.THRUPUT_PROVIDER, change }),
    ).resolves.toBeNull();
    expect(replies).toEqual([{ channel: THRUPUT_RESPONSE_CHANNEL, change }]);
    expect(mockOnMessage({ type: "OTHER" })).toBeUndefined();
  });
});
