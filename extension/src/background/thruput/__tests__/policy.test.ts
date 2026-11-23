jest.mock("webextension-polyfill", () => ({
  runtime: {
    id: "wallet",
    getURL: (path: string) => `chrome-extension://wallet/${path}`,
  },
  webNavigation: { getFrame: jest.fn() },
}));

import browser from "webextension-polyfill";

import {
  requestRecord,
  requestText,
  requireLiveThruputDocument,
  requireThruputOrigin,
  requireThruputUi,
  type ThruputSender,
} from "../policy";

const page = {
  id: "wallet",
  frameId: 0,
  tab: { id: 7 },
  documentId: "document-1",
  url: "https://app.example/swap",
  origin: "https://app.example",
} as ThruputSender;

describe("Thruput page senders", () => {
  it("accepts a top-level http(s) document and returns its origin", () => {
    expect(requireThruputOrigin(page)).toBe("https://app.example");
  });

  it.each([
    ["another extension", { id: "other" }],
    ["a frame", { frameId: 1 }],
    ["no tab", { tab: undefined }],
    ["no document ID", { documentId: undefined }],
    ["an opaque origin", { origin: "null" }],
  ])("rejects %s", (_name, change) => {
    expect(() => requireThruputOrigin({ ...page, ...change })).toThrow(
      "A top-level web page is required",
    );
  });

  it.each([
    ["a file page", { url: "file:///tmp/a.html", origin: "file://" }],
    ["a URL from another origin", { url: "https://evil.example/" }],
  ])("rejects %s", (_name, change) => {
    expect(() => requireThruputOrigin({ ...page, ...change })).toThrow(
      "Untrusted document origin",
    );
  });

  it("requires the same live document in the tab", async () => {
    const getFrame = jest.mocked(browser.webNavigation.getFrame);
    getFrame.mockResolvedValue({
      documentId: "document-1",
      url: "https://app.example/other",
    } as never);
    await expect(requireLiveThruputDocument(page)).resolves.toBeUndefined();
    getFrame.mockResolvedValue({
      documentId: "document-2",
      url: "https://app.example/swap",
    } as never);
    await expect(requireLiveThruputDocument(page)).rejects.toThrow(
      "The requesting document changed",
    );
  });
});

describe("Thruput wallet UI senders", () => {
  it("accepts the wallet's index page, including the popup and approvals", () => {
    for (const url of [
      "chrome-extension://wallet/index.html",
      "chrome-extension://wallet/index.html#/thruput?approval=1",
      "chrome-extension://wallet/index.html?mode=sidebar",
    ])
      expect(() => requireThruputUi({ id: "wallet", url })).not.toThrow();
  });

  it("accepts the development server popup", () => {
    expect(() =>
      requireThruputUi({ id: "wallet", url: "http://localhost:9000/#/" }),
    ).not.toThrow();
  });

  it.each([
    ["a web page", { id: "wallet", url: "https://app.example/" }],
    [
      "another extension page",
      { id: "wallet", url: "chrome-extension://wallet/other.html" },
    ],
    [
      "another extension",
      { id: "other", url: "chrome-extension://wallet/index.html" },
    ],
    ["a sender without a URL", { id: "wallet" }],
  ])("rejects %s", (_name, sender) => {
    expect(() => requireThruputUi(sender as ThruputSender)).toThrow(
      "Trusted wallet UI required",
    );
  });
});

describe("Thruput request fields", () => {
  it("accepts only plain objects as requests", () => {
    expect(requestRecord({ a: 1 })).toEqual({ a: 1 });
    for (const input of [null, "text", [1]])
      expect(() => requestRecord(input)).toThrow("Invalid wallet request");
  });

  it("limits text fields", () => {
    expect(requestText("abc", 3)).toBe("abc");
    expect(() => requestText("abcd", 3)).toThrow(
      "Invalid wallet request field",
    );
    expect(() => requestText(1)).toThrow("Invalid wallet request field");
  });
});
