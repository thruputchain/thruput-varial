import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import { chromium, expect } from "@playwright/test";
import {
  createThruputClient,
  HttpTransport,
  prepareTransaction,
  defaultWalletAdapter,
  addressFromBase58,
  fixedFromBase58,
  toBase58,
  fromHex0x,
  serializeTransaction,
  toHex0x,
  hashFromBase58,
  isThruputError,
  deriveEntrypointID,
  prepareContractDeployment,
  pubkeyAccountPreimage,
  addressToStrkey,
  createProviderWalletClient,
  defineSignedOperation,
  mintToken,
  randomNonce,
  readContractArtifactSpec,
  returnedToken,
} from "@thruputchain/client";
import {
  defineContractMethod,
  createContractCodecContext,
  ContractTypeKind,
} from "@thruputchain/client/contract";
import {
  ERC20,
  ERC20Permit,
  DefaultWallet,
} from "@thruputchain/client/contracts";
import { verifySignTransactionResult } from "@thruputchain/client/provider";
import {
  AuthClaimType,
  CryptographicScheme,
  codec,
  ed25519PublicKey,
  gasAmount,
  NATIVE_TOKEN_ADDRESS,
  serialize,
} from "@thruputchain/protocol";

// Disposable browser profile and test funds only. Never use a user's wallet.
const hosted = process.argv.includes("--futurenet");
if (process.argv.includes("--devnet"))
  throw new Error("Devnet is now Futurenet. Use --futurenet.");
const futurenetHash = "DFizVugYrvktaiKivvCx2P1ApArLuyYmH6vN3HN7FcNT";
const existingLocalnet = process.argv.includes("--existing-localnet");
if (hosted && existingLocalnet)
  throw new Error("Choose futurenet or existing localnet, not both");
const cli = process.env.THRUPUT_CLI;
const localPort = Number(process.env.THRUPUT_LOCAL_RPC_PORT || "9545");
if (!hosted && !existingLocalnet && (!cli || !cli.startsWith("/")))
  throw new Error("Set THRUPUT_CLI to the absolute path of a compatible CLI");
const extension = resolve("extension/build");
const directory = await mkdtemp(join(tmpdir(), "thruput-varial-"));
let node;
if (!hosted && !existingLocalnet) {
  const probe = createServer();
  await new Promise((accept, reject) => {
    probe.once("error", reject);
    probe.listen(localPort, "127.0.0.1", accept);
  });
  await new Promise((accept) => probe.close(accept));
  node = spawn(
    cli,
    [
      "--non-interactive",
      "--json",
      "node",
      "--port",
      String(localPort),
      ...(process.env.THRUPUT_DEVNODE_BINARY
        ? ["--hog-devnode-binary", process.env.THRUPUT_DEVNODE_BINARY]
        : ["--hog-devnode-version", "0.1.38-rc.4"]),
      "--ramdb-bytes",
      "256M",
    ],
    {
      cwd: directory,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: join(directory, "config"),
        XDG_CACHE_HOME: join(directory, "cache"),
        XDG_DATA_HOME: join(directory, "data"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
}
let nodeLog = "";
node?.stdout.on("data", (chunk) => {
  nodeLog = (nodeLog + chunk).slice(-16000);
});
node?.stderr.on("data", (chunk) => {
  nodeLog = (nodeLog + chunk).slice(-16000);
});
let client;
let context;
let passed = false;
const site = createServer((_, response) => {
  response.setHeader("content-type", "text/html");
  response.end(
    "<!doctype html><title>Thruput wallet acceptance</title><h1>Local wallet fixture</h1>",
  );
});
// Two more addresses of the local node, for a custom network that the test
// adds and then moves to another RPC of the same network.
const relays = [0, 1].map(() =>
  createServer((incoming, outgoing) => {
    const forward = httpRequest(
      {
        host: "127.0.0.1",
        port: localPort,
        path: incoming.url,
        method: incoming.method,
        headers: incoming.headers,
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      },
    );
    forward.on("error", () => outgoing.destroy());
    incoming.pipe(forward);
  }),
);
const relayUrl = (relay) => `http://127.0.0.1:${relay.address().port}`;
const delay = (ms) => new Promise((accept) => setTimeout(accept, ms));
// With WALLET_SCREENSHOT_DIR set, saves a screenshot of a wallet window.
const saveScreenshot = async (target, name) => {
  if (!process.env.WALLET_SCREENSHOT_DIR) return;
  await mkdir(process.env.WALLET_SCREENSHOT_DIR, { recursive: true });
  await target.waitForTimeout(800);
  await target.screenshot({
    path: join(process.env.WALLET_SCREENSHOT_DIR, `${name}.png`),
  });
};
// The short Z address that the wallet shows for a base58 account address.
const shortZ = (address) => {
  const z = addressToStrkey(addressFromBase58(address));
  return `${z.slice(0, 4)}…${z.slice(-4)}`;
};
try {
  for (let attempt = 0; ; attempt++) {
    if (node && node.exitCode !== null)
      throw new Error(`Node exited: ${nodeLog}`);
    try {
      client = await createThruputClient({
        transport: new HttpTransport(
          hosted
            ? "https://rpc.thruput.network"
            : `http://127.0.0.1:${localPort}`,
          { timeoutMs: hosted ? 15000 : 2000 },
        ),
      });
      await client.getChainTip({});
      break;
    } catch (error) {
      if (hosted || existingLocalnet || attempt >= 60)
        throw new Error(
          `${hosted ? "Hosted Futurenet is incompatible or unavailable" : "Local runtime did not become ready"}: ${error instanceof Error ? error.message : error}. ${nodeLog}`,
        );
      await delay(500);
    }
  }
  assert.equal(
    toBase58((await client.getNetworkInfo({})).networkHash),
    hosted ? futurenetHash : "1".repeat(32),
    "RPC matches the configured network identity",
  );
  console.log("RPC version:", await client.getVersionInfo({}));
  await new Promise((accept) => site.listen(0, "127.0.0.1", accept));
  context = await chromium.launchPersistentContext(join(directory, "browser"), {
    // Playwright's own Chromium, unless CHROMIUM_PATH selects another one.
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: false,
    args: [
      "--headless=new",
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
    viewport: { width: 460, height: 760 },
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).hostname;
  const wallet = await context.newPage();
  wallet.on("pageerror", (error) =>
    console.error("Wallet page error:", error.message),
  );
  await wallet.goto(`chrome-extension://${extensionId}/index.html#/`);
  await wallet.waitForURL("**/index.html#/welcome");
  // Exercise the real encrypted-vault creation handler without logging its secrets.
  const created = await wallet.evaluate(async () =>
    chrome.runtime.sendMessage({
      type: "CREATE_ACCOUNT",
      password: "disposable-fixture-password",
      isOverwritingAccount: false,
    }),
  );
  assert.ok(created.publicKey, "account creation returned a public key");
  const confirmed = await wallet.evaluate(async () => {
    const backup = await chrome.runtime.sendMessage({
      type: "SHOW_BACKUP_PHRASE",
      activePublicKey: null,
      password: "disposable-fixture-password",
    });
    const result = await chrome.runtime.sendMessage({
      type: "CONFIRM_MNEMONIC_PHRASE",
      mnemonicPhraseToConfirm: backup.mnemonicPhrase,
    });
    return result.isCorrectPhrase;
  });
  assert.equal(
    confirmed,
    true,
    "fixture completes the normal onboarding state",
  );
  const callWallet = (action, input = {}) =>
    wallet.evaluate(
      async ({ action, input }) => {
        const response = await chrome.runtime.sendMessage({
          type: "THRUPUT_UI",
          action,
          ...input,
        });
        if (response.error) throw new Error(response.error.message);
        return response.result;
      },
      { action, input },
    );
  assert.equal((await callWallet("state")).network, "futurenet");
  if (!hosted) await callWallet("network", { network: "localnet" });
  const stellarBalanceRequests = [];
  wallet.on("request", (request) => {
    if (/127\.0\.0\.1:800[01].*balances/.test(request.url()))
      stellarBalanceRequests.push(request.url());
  });
  // The wallet opens on Stellar until Thruput mode is on. Reload, because
  // the open popup has already read the mode.
  await callWallet("setMode", { enabled: true });
  await wallet.goto(`chrome-extension://${extensionId}/index.html#/`);
  await wallet.reload();
  try {
    await wallet.getByTestId("thruput-home").waitFor();
  } catch (error) {
    console.error("Wallet route:", wallet.url());
    console.error(
      "Visible headings:",
      await wallet.locator("h1,h2,[role=alert]").allTextContents(),
    );
    console.error("Public wallet state:", await callWallet("state"));
    throw error;
  }
  const state = await callWallet("state");
  assert.equal(
    state.networkHash,
    toBase58((await client.getNetworkInfo({})).networkHash),
  );
  const account = state.accounts[0];
  assert.ok(account.address);
  const findHistoryRow = async (owner, hash, kind) => {
    let cursors;
    for (let page = 0; page < 50; page++) {
      const history = await callWallet("history", {
        account: owner,
        networkHash: state.networkHash,
        cursors,
      });
      assert.deepEqual(history.unavailable, []);
      const row = history.rows.find(
        (item) => item.hash === hash && item.kind === kind,
      );
      if (row || !history.hasMore) return row;
      cursors = history.cursors;
    }
    throw new Error(
      "History did not reach the test transaction within 50 pages",
    );
  };
  const backup = () =>
    wallet.evaluate(async () => {
      const response = await chrome.runtime.sendMessage({
        type: "SHOW_BACKUP_PHRASE",
        activePublicKey: null,
        password: "disposable-fixture-password",
      });
      if (response.error) throw new Error("Fixture backup failed");
      return response.mnemonicPhrase;
    });
  const originalBackup = await backup();
  const openRoute = async (route) => {
    await wallet.goto(`chrome-extension://${extensionId}/index.html#${route}`);
  };
  await expect(wallet.getByTestId("thruput-mode-pill")).toHaveCount(0);
  // In Thruput mode, Varial's Settings → Network shows the Thruput networks.
  await wallet.getByTestId("account-chip").click();
  await wallet.getByTestId("account-sheet-settings").click();
  const networkLink = wallet.getByTestId("settings-network-link");
  await expect(networkLink).toContainText(
    hosted ? "Thruput · Futurenet" : "Thruput · Localnet",
  );
  await saveScreenshot(wallet, "settings");
  await networkLink.click();
  const networkSelect = wallet.getByTestId("thruput-network-select");
  const stellarSelect = wallet.getByTestId("network-settings-select");
  const chain = wallet.getByRole("group", { name: "Chain" });
  const stellar = chain.getByRole("button", { name: "Stellar" });
  const thruput = chain.getByRole("button", { name: "Thruput" });
  await expect(thruput).toHaveAttribute("aria-pressed", "true");
  await stellar.click();
  await expect(stellarSelect).toHaveValue("Test Net");
  await stellarSelect.selectOption("Future Net");
  await expect(stellarSelect).toHaveValue("Future Net");
  await thruput.click();
  await expect(networkSelect).toHaveValue(state.network);
  await stellar.click();
  await expect(stellarSelect).toHaveValue("Future Net");
  await saveScreenshot(wallet, "stellar-network-settings");
  await wallet.getByTestId("BackButton").click();
  await expect(networkLink).toContainText("Stellar · Future Net");
  await networkLink.click();
  await stellarSelect.selectOption("Test Net");
  await thruput.click();
  await expect(networkSelect).toHaveValue(state.network);
  assert.equal(
    await wallet.locator('option[value="futurenet"]').isEnabled(),
    true,
  );
  await networkSelect.selectOption(hosted ? "futurenet" : "localnet");
  await expect(networkSelect).toBeEnabled();
  await saveScreenshot(wallet, "network-settings");
  // Each network opens Varial's network details, with its identity.
  await wallet
    .getByTestId("thruput-network-row")
    .filter({ hasText: hosted ? "Thruput Futurenet" : "Thruput Localnet" })
    .click();
  await expect(wallet.getByTestId("thruput-network-hash")).toHaveValue(
    state.networkHash,
  );
  await expect(wallet.getByLabel("Name", { exact: true })).toBeDisabled();
  await saveScreenshot(wallet, "network-details");
  if (!hosted) {
    // A custom network: added with the identity the user confirms, renamed,
    // moved to another RPC of the same network, and removed.
    for (const relay of relays)
      await new Promise((accept) => relay.listen(0, "127.0.0.1", accept));
    await openRoute("/manage-network/network-settings");
    await wallet.getByText("Add custom network", { exact: true }).click();
    await wallet.getByLabel("Name", { exact: true }).fill("Relay node");
    await wallet
      .getByLabel("RPC URL", { exact: true })
      .fill(relayUrl(relays[0]));
    await saveScreenshot(wallet, "network-add");
    await wallet.getByTestId("thruput-network-add").click();
    await expect(wallet.getByTestId("thruput-probed-hash")).toHaveText(
      state.networkHash,
    );
    await saveScreenshot(wallet, "network-add-identity");
    await wallet.getByTestId("thruput-network-identity-confirm").click();
    const relayRow = wallet
      .getByTestId("thruput-network-row")
      .filter({ hasText: "Relay node" });
    await relayRow.click();
    // Not selected: Thruput adds without switching unless the user asks.
    await expect(wallet.getByTestId("thruput-network-hash")).toHaveValue(
      state.networkHash,
    );
    await wallet.getByLabel("Name", { exact: true }).fill("Moved node");
    await wallet
      .getByLabel("RPC URL", { exact: true })
      .fill(relayUrl(relays[1]));
    await saveScreenshot(wallet, "network-edit");
    await wallet.getByTestId("thruput-network-save").click();
    const movedRow = wallet
      .getByTestId("thruput-network-row")
      .filter({ hasText: "Moved node" });
    await movedRow.click();
    await expect(wallet.getByLabel("RPC URL", { exact: true })).toHaveValue(
      relayUrl(relays[1]),
    );
    await wallet.getByTestId("thruput-network-remove").click();
    await saveScreenshot(wallet, "network-remove");
    await wallet.getByTestId("thruput-network-remove-confirm").click();
    await wallet.getByTestId("thruput-network-select").waitFor();
    await expect(movedRow).toHaveCount(0);
  }
  // Add wallet in the Wallets sheet offers the Thruput prototype import.
  await openRoute("/");
  await wallet.getByTestId("account-chip").click();
  await wallet.getByTestId("thruput-add-wallet").click();
  await wallet
    .getByText("Import a Thruput prototype account", { exact: true })
    .click();
  await wallet
    .getByLabel("Prototype recovery phrase", { exact: true })
    .fill(
      "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
    );
  await wallet
    .getByLabel("Wallet password", { exact: true })
    .fill("disposable-fixture-password");
  // As in Varial, Import needs the acknowledgement, then opens Home on the
  // imported account.
  const importButton = wallet.getByTestId("thruput-import-button");
  await expect(importButton).toBeDisabled();
  // The design system draws the box over the input, so click the label.
  await wallet.locator('label[for="thruput-import-authorization"]').click();
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await wallet.getByTestId("thruput-home").waitFor();
  const afterImport = await callWallet("state");
  const imported = afterImport.accounts.find(
    (item) =>
      item.address ===
      toBase58(
        fromHex0x(
          "0x239d7857a310629019f15816cfd0fbb95e1efd091e39ad9eb5eed69a5bc49569",
        ),
      ),
  );
  assert.ok(
    imported,
    "prototype import recovers the key-hash pubkey-account address",
  );
  assert.equal(imported.importSource.derivationPath, "m/44'/1'/0'");
  assert.equal(
    originalBackup === (await backup()),
    true,
    "prototype import preserves the primary backup",
  );
  assert.equal(afterImport.selectedAccount, imported.address);
  // Back to the first account in the Wallets sheet.
  await wallet.getByTestId("account-chip").click();
  const rows = wallet.getByTestId("thruput-wallet-row");
  await expect(rows).toHaveCount(afterImport.accounts.length);
  await expect(
    rows.filter({ hasText: shortZ(imported.address) }),
  ).toContainText("Imported");
  await rows.filter({ hasText: shortZ(account.address) }).click();
  await expect
    .poll(async () => (await callWallet("state")).selectedAccount)
    .toBe(account.address);
  await openRoute("/");
  // A new account has no HOG, so Home shows the funding card, not Swap.
  assert.equal(
    await wallet.getByTestId("thruput-swap").isDisabled(),
    true,
    "swap is not available yet",
  );
  await wallet.getByTestId("thruput-fund").click();
  await wallet
    .getByTestId("thruput-not-funded")
    .waitFor({ state: "detached", timeout: 60000 });
  assert.ok(
    (await client.getBalance({ address: addressFromBase58(account.address) }))
      .rawBalance > 0n,
  );
  await wallet
    .getByTestId("account-view-total-balance")
    .filter({ hasText: /[1-9]/ })
    .waitFor();
  assert.match(
    await wallet.getByTestId("account-view-total-balance").innerText(),
    /^\d+(?:\.\d+)?$/,
    "home balance has no token suffix",
  );
  await wallet.getByText("Native tokens", { exact: true }).waitFor();
  await wallet.getByTestId("thruput-add-token").click();
  // The lookup reads the token from its contract. The native token is
  // already tracked, so it shows without an Add button.
  await wallet
    .getByTestId("thruput-token-search")
    .fill(
      addressToStrkey(addressFromBase58("11111111111111111111111111111112")),
    );
  await expect(wallet.getByTestId("thruput-token-result")).toContainText(
    "Native tokens",
    { timeout: 30000 },
  );
  assert.equal(await wallet.getByTestId("thruput-token-add").count(), 0);
  await saveScreenshot(wallet, "add-token");
  assert.equal(await wallet.getByTestId("thruput-receive-qr").count(), 0);
  await openRoute("/");
  await wallet.locator("#thruput-nav-btn-receive").click();
  await wallet.getByTestId("thruput-receive-qr").waitFor();
  const zAddress = addressToStrkey(addressFromBase58(account.address));
  assert.equal(
    await wallet.getByTestId("thruput-receive-address").innerText(),
    `${zAddress.slice(0, 4)}…${zAddress.slice(-4)}`,
    "receive shows the short Z address, as Varial shows a Stellar address",
  );
  // The screen shows only the short address. Check the full address that
  // the copy button writes. The page records it, so the test does not need
  // clipboard permission.
  await wallet.evaluate(() => {
    window.__copiedAddress = undefined;
    navigator.clipboard.writeText = async (text) => {
      window.__copiedAddress = text;
    };
  });
  await wallet.getByTestId("thruput-receive-copy").click();
  await wallet.waitForFunction(() => window.__copiedAddress !== undefined);
  assert.equal(
    await wallet.evaluate(() => window.__copiedAddress),
    zAddress,
    "receive copies the Z address",
  );
  assert.equal(
    await wallet.getByText(account.stellarPublicKey, { exact: true }).count(),
    0,
  );
  assert.equal(await wallet.getByTestId("thruput-fund").count(), 0);
  if (process.env.THRUPUT_QR_DECODER) {
    const image = join(directory, "receive-qr.png");
    await wallet.getByTestId("thruput-receive-qr").screenshot({ path: image });
    const decoded = execFileSync(
      process.env.THRUPUT_QR_DECODER,
      ["--quiet", "--raw", image],
      { encoding: "utf8" },
    ).trim();
    assert.equal(decoded, zAddress, "rendered QR decodes to the Z address");
    console.log("PASS: rendered receive QR decodes to the selected account");
  }
  await openRoute("/");
  await wallet.getByTestId("thruput-send").click();
  const recipientBefore = (
    await client.getBalance({ address: addressFromBase58(imported.address) })
  ).rawBalance;
  const pagesBefore = context.pages().length;
  // Varial's steps: token, recipient, amount, then the review sheet.
  await wallet.getByTestId("thruput-send-token").first().waitFor();
  await saveScreenshot(wallet, "send-asset");
  await wallet.getByTestId("thruput-send-token").first().click();
  await wallet
    .getByTestId("thruput-send-to-input")
    .fill(addressToStrkey(addressFromBase58(imported.address)));
  await wallet.getByTestId("thruput-send-to-suggestion").waitFor();
  await saveScreenshot(wallet, "send-to");
  await wallet.getByTestId("thruput-send-to-continue").click();
  await wallet.getByTestId("thruput-send-amount").fill("1");
  await saveScreenshot(wallet, "send-amount");
  await wallet.getByTestId("thruput-send-review-button").click();
  // The wallet's own send is confirmed in the popup, not in a new window.
  await wallet.getByTestId("thruput-send-review").waitFor();
  assert.equal(
    await wallet.getByTestId("thruput-review-amount").innerText(),
    "1 Native tokens",
    "the review shows the decoded amount",
  );
  await saveScreenshot(wallet, "send-review");
  await wallet.getByTestId("thruput-send-confirm").click();
  await wallet.getByTestId("thruput-send-done").waitFor({ timeout: 60000 });
  assert.match(
    await wallet.getByTestId("thruput-sending").innerText(),
    /1 Native tokens\s+was sent to/,
  );
  await saveScreenshot(wallet, "send-sent");
  assert.equal(context.pages().length, pagesBefore, "Send opens no window");
  // Activity lists the record that this wallet saved.
  await openRoute("/thruput/activity");
  await wallet.getByTestId("thruput-history-item").first().waitFor();
  const transfer = (await callWallet("state")).outgoing.find(
    (item) => item.account === account.address,
  );
  assert.ok(transfer, "Send persists its signed transaction");
  const transferReceipt = await client.waitForTransactionReceipt(
    hashFromBase58(transfer.hash),
    { timeoutMs: 30000 },
  );
  assert.equal(transferReceipt.execution.result, "return");
  console.log("Send transfer confirmed:", transfer.hash);
  await expect
    .poll(
      async () =>
        (
          await client.getBalance({
            address: addressFromBase58(imported.address),
          })
        ).rawBalance,
      { timeout: 30000 },
    )
    .toBeGreaterThan(recipientBefore);
  // A new recipient funds its balance-row storage from the transfer. Check
  // the nominal amount in the indexed event, not only the free balance.
  await expect
    .poll(
      async () => {
        return (
          await findHistoryRow(imported.address, transfer.hash, "received")
        )?.rawAmount;
      },
      { timeout: 30000 },
    )
    .toBe("10000000");
  await callWallet("observe", {
    hash: transfer.hash,
    networkHash: state.networkHash,
  });
  await openRoute("/");
  await wallet.getByTestId("thruput-home").waitFor();
  // Token details list the native token's transfers, the send included.
  await wallet
    .getByTestId("thruput-token-row")
    .filter({ hasText: "Native tokens" })
    .click();
  const tokenDetail = wallet.getByTestId("thruput-token-detail");
  await tokenDetail
    .getByTestId("thruput-history-item")
    .first()
    .waitFor({ timeout: 30000 });
  // The details sheet slides in after it renders.
  if (process.env.WALLET_SCREENSHOT_DIR) await wallet.waitForTimeout(1500);
  await saveScreenshot(wallet, "token-detail");
  await wallet.getByTestId("thruput-token-options").click();
  await wallet.getByText("Copy address", { exact: true }).waitFor();
  assert.equal(await wallet.getByTestId("thruput-token-remove").count(), 0);
  await saveScreenshot(wallet, "token-detail-menu");
  await wallet.keyboard.press("Escape");
  // Send from the details starts at Send to, and closing it returns to them.
  await wallet.getByTestId("thruput-token-send").click();
  await wallet.getByTestId("thruput-send-to-input").waitFor();
  assert.equal(await wallet.getByTestId("thruput-send-token").count(), 0);
  await saveScreenshot(wallet, "token-detail-send");
  await wallet
    .locator(".Send__step:not(.Send__step--hidden)")
    .getByTestId("BackButton")
    .click();
  await wallet.getByTestId("thruput-token-detail").waitFor();
  await openRoute("/");
  await wallet.getByTestId("thruput-home").waitFor();
  assert.deepEqual(
    stellarBalanceRequests,
    [],
    "Thruput home does not fetch Stellar balances",
  );
  for (const width of [360, 800]) {
    await wallet.setViewportSize({ width, height: 760 });
    assert.equal(
      await wallet.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `wallet overflow at ${width}px`,
    );
    if (process.env.WALLET_SCREENSHOT_DIR) {
      await mkdir(process.env.WALLET_SCREENSHOT_DIR, { recursive: true });
      await wallet.screenshot({
        path: join(process.env.WALLET_SCREENSHOT_DIR, `wallet-${width}.png`),
        fullPage: true,
      });
    }
  }
  await wallet.evaluate(() => localStorage.setItem("i18nextLng", "pt"));
  await wallet.reload();
  await expect(wallet.getByTestId("thruput-receive")).toHaveText("Adicionar");
  await wallet.evaluate(() => localStorage.setItem("i18nextLng", "en"));
  await wallet.reload();
  await wallet.getByTestId("thruput-home").waitFor();

  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${site.address().port}`);
  await page.evaluate(
    () =>
      new Promise((accept) => {
        window.addEventListener("thruput:announceProvider", (event) => {
          if (event.detail.info.id !== "network.thruput.varial") return;
          window.walletProvider = event.detail;
          window.walletChanges = [];
          event.detail.on("change", (session) =>
            window.walletChanges.push(session),
          );
          accept();
        });
        window.dispatchEvent(new Event("thruput:requestProvider"));
      }),
  );
  const invoke = (request) =>
    page.evaluate(
      async (request) => window.walletProvider.request(request),
      request,
    );
  await openRoute("/settings");
  await wallet
    .getByRole("button", { name: "Lock Varial", exact: true })
    .click();
  await wallet.getByRole("button", { name: "Unlock", exact: true }).waitFor();
  const connectionPage = context.waitForEvent("page");
  const connecting = invoke({ method: "connect" });
  void connecting.catch(() => {});
  const connectPopup = await connectionPage;
  await connectPopup
    .locator('input[type="password"]')
    .fill("disposable-fixture-password");
  await connectPopup
    .getByRole("button", { name: "Unlock", exact: true })
    .click();
  await connectPopup.getByTestId("thruput-connect").waitFor();
  await saveScreenshot(connectPopup, "approval-connect");
  await connectPopup
    .getByRole("button", { name: "Connect", exact: true })
    .click();
  const connected = await connecting;
  assert.equal(connected.accounts[0].address, account.address);
  const restartWorker = async () => {
    const cdp = await context.newCDPSession(page);
    const { targetInfos } = await cdp.send("Target.getTargets");
    const background = targetInfos.find(
      (target) =>
        target.type === "service_worker" &&
        target.url.startsWith(`chrome-extension://${extensionId}/`),
    );
    assert.ok(background, "extension worker is running");
    const oldWorker = context
      .serviceWorkers()
      .find((entry) => entry.url() === background.url);
    assert.ok(oldWorker, "Playwright tracks the original worker");
    await oldWorker.evaluate(() => {
      globalThis.__thruputRestartProbe = true;
    });
    const versions = new Map();
    cdp.on("ServiceWorker.workerVersionUpdated", ({ versions: updates }) => {
      for (const version of updates) versions.set(version.versionId, version);
    });
    await cdp.send("ServiceWorker.enable");
    const activeVersion = () =>
      [...versions.values()].find(
        (version) =>
          version.scriptURL === background.url &&
          version.runningStatus === "running",
      );
    await expect.poll(() => !!activeVersion()).toBe(true);
    const versionId = activeVersion().versionId;
    await cdp.send("ServiceWorker.stopWorker", { versionId });
    await expect
      .poll(() => versions.get(versionId)?.runningStatus)
      .toBe("stopped");
    const restartedSession = await invoke({ method: "getSession" });
    const restartedWorker = context
      .serviceWorkers()
      .find((entry) => entry.url() === background.url);
    assert.ok(restartedWorker, "extension worker is running again");
    assert.equal(
      await restartedWorker.evaluate(() => globalThis.__thruputRestartProbe),
      undefined,
      "restarted worker has a fresh global context",
    );
    await cdp.detach();
    return restartedSession;
  };
  const restartedSession = await restartWorker();
  assert.deepEqual(
    restartedSession,
    connected,
    "worker restart preserves the authorized session",
  );
  assert.equal(
    await page.evaluate(() => window.walletChanges.length),
    1,
    "connect change is delivered before response",
  );
  const capability = await invoke({
    method: "getCapabilities",
    params: { account: account.address, networkHash: state.networkHash },
  });
  assert.equal(capability.atomicBatch.maxCalls, 16);

  const publicAccount = {
    address: addressFromBase58(account.address),
    authClaim: {
      claim_type: AuthClaimType.kPubkeySignature,
      pubkey_preimage: pubkeyAccountPreimage(
        {
          scheme: CryptographicScheme.Ed25519,
          ed25519: ed25519PublicKey(fixedFromBase58(account.publicKey, 32)),
        },
        0n,
      ),
    },
  };
  const approveAndSubmit = async (transaction, expectSuccess = true) => {
    const unsigned = toHex0x(serializeTransaction(transaction));
    const opened = context.waitForEvent("page");
    const pending = invoke({
      method: "signTransaction",
      params: {
        account: account.address,
        networkHash: state.networkHash,
        transaction: unsigned,
      },
    });
    void pending.catch(() => {});
    const popup = await opened;
    await popup.getByTestId("thruput-approval-confirm").click();
    const signed = await pending;
    await verifySignTransactionResult(
      signed,
      unsigned,
      connected.accounts[0],
      state.networkHash,
    );
    const result = await invoke({
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: state.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    });
    assert.equal(result.hash, signed.hash);
    const receipt = await client.waitForTransactionReceipt(
      hashFromBase58(result.hash),
      { timeoutMs: 30000 },
    );
    assert.equal(receipt.execution.result === "return", expectSuccess);
    return receipt;
  };
  const transaction = await prepareTransaction(client, publicAccount, {
    invocation: defaultWalletAdapter.createRootInvocation(
      publicAccount.address,
      {
        gasLimit: gasAmount(1_000_000n),
        invocation: ERC20.v0_1.transfer.invocation(
          addressFromBase58("11111111111111111111111111111112"),
          gasAmount(500_000n),
          { receiver: publicAccount.address, amount: 1n },
        ),
      },
    ),
  });
  const unsigned = toHex0x(serializeTransaction(transaction));
  const signingPage = context.waitForEvent("page");
  const signing = invoke({
    method: "signTransaction",
    params: {
      account: account.address,
      networkHash: state.networkHash,
      transaction: unsigned,
    },
  });
  void signing.catch(() => {});
  const signPopup = await signingPage;
  if (process.env.REQUIRE_THRUPUT_SIMULATION === "1") {
    await signPopup.getByTestId("thruput-transaction-details-button").click();
    await signPopup
      .getByRole("button", { name: "Simulate invocation" })
      .click();
    try {
      await signPopup.getByText("Simulation result", { exact: true }).waitFor();
    } catch (error) {
      console.error(
        "Simulation error:",
        await signPopup.locator("[role=alert]").allTextContents(),
      );
      throw error;
    }
    const simulation = JSON.parse(await signPopup.locator("pre").innerText());
    if (simulation.output.result === "abort") {
      console.error(
        "Decoded simulation abort:",
        DefaultWallet.v0_1.execute.decodeViewOutcome({
          ...simulation,
          stateBlockHeight: BigInt(simulation.stateBlockHeight),
          gasUsed: BigInt(simulation.gasUsed),
          output: {
            result: "abort",
            abortData: fromHex0x(simulation.output.abortData),
          },
        }),
      );
    }
    assert.equal(
      simulation.output.result,
      "return",
      "authorized wallet-root simulation returns normally",
    );
    for (const event of simulation.events) {
      assert.equal(toBase58(addressFromBase58(event.address)), event.address);
      assert.match(event.data, /^0x(?:[0-9a-f]{2})*$/);
      for (const topic of event.topics)
        assert.match(topic, /^0x(?:[0-9a-f]{2})*$/);
    }
  }
  if (process.env.WALLET_SCREENSHOT_DIR) {
    await signPopup.getByTestId("thruput-sign").waitFor();
    const details = signPopup.getByTestId("thruput-transaction-details-button");
    // After a simulation, the window is already on the details pane.
    if (await details.isVisible()) {
      await saveScreenshot(signPopup, "approval-sign");
      await details.click();
    }
    await saveScreenshot(signPopup, "approval-sign-details");
  }
  await signPopup.getByTestId("thruput-approval-confirm").click();
  const signed = await signing;
  await verifySignTransactionResult(
    signed,
    unsigned,
    connected.accounts[0],
    state.networkHash,
  );
  assert.equal(
    await page.evaluate(() => window.walletChanges.length),
    1,
    "signing does not emit a spurious session change",
  );
  const result = await invoke({
    method: "submitTransaction",
    params: {
      account: account.address,
      networkHash: state.networkHash,
      signedTransaction: signed.signedTransaction,
    },
  });
  assert.equal(result.hash, signed.hash);
  const receipt = await client.waitForTransactionReceipt(
    hashFromBase58(signed.hash),
    { timeoutMs: 30000 },
  );
  assert.equal(receipt.execution.result, "return");
  console.log("Provider transfer confirmed:", signed.hash);

  // An app that uses the client sends a batch with an auth-token grant that
  // the wallet mints, and a token that an earlier call returns. The review
  // shows both, and the transaction commits.
  const permitWallet = prepareContractDeployment({
    deployer: publicAccount.address,
    contract: new Uint8Array(
      await readFile(
        new URL("./fixtures/permit_wallet.rv32a", import.meta.url),
      ),
    ),
  });
  const permitSpec = readContractArtifactSpec(
    serialize(permitWallet.contract, codec.Contract),
    permitWallet.contractHash,
  );
  assert.equal(permitSpec.kind, "spec");
  const permitMethod = (interfaceName, name) => {
    const { spec } = permitSpec;
    const entry = spec.interfaces.find((item) => item.name === interfaceName);
    const method = entry?.methods.find((item) => item.name === name);
    assert.ok(method, `${interfaceName}.${name} is in the permit wallet spec`);
    return defineContractMethod({
      entrypoint: deriveEntrypointID(entry.name, entry.vers, name),
      args: method.args.map(({ name, ty }) => ({
        abiName: name,
        publicName: name,
        type: ty,
      })),
      returnType: method.return_type,
      throws: [],
      codecs: createContractCodecContext(spec.type_defs),
    });
  };
  await approveAndSubmit(
    await prepareTransaction(client, publicAccount, {
      invocation: defaultWalletAdapter.createDeploymentInvocation(
        publicAccount.address,
        permitWallet,
        {
          gasLimit: gasAmount(10_000_000n),
          amount: 50_000_000n,
          initializer: permitMethod("PermitWallet", "initialize").invocation(
            permitWallet.address,
            gasAmount(2_000_000n),
            {
              administrator: publicAccount.address,
              // The Varial account signs the permits, with signOperation.
              owner: fixedFromBase58(account.publicKey, 32),
            },
          ),
        },
      ),
      contractsToDeploy: [permitWallet.contract],
    }),
  );
  // The imported account already has a balance, so the grants' transfers
  // do not pay for a new balance row.
  const grantRecipient = addressFromBase58(imported.address);
  const grantBalance = async () =>
    (await client.getBalance({ address: grantRecipient })).rawBalance;
  const grantBalanceBefore = await grantBalance();
  const spend = (grant, amount) =>
    ERC20Permit.v0_1.transferFromSigned.call({
      address: NATIVE_TOKEN_ADDRESS,
      gasLimit: gasAmount(2_000_000n),
      args: { receiver: grantRecipient, grant, amount },
    });
  // The app's provider is the page's: the same announcement, and requests
  // that go through the page.
  const announced = await page.evaluate(() => ({
    info: window.walletProvider.info,
    supportedMethods: [...window.walletProvider.supportedMethods],
  }));
  assert.ok(announced.supportedMethods.includes("tokenAuthorization"));
  assert.ok(announced.supportedMethods.includes("signOperation"));
  const appWallet = createProviderWalletClient({
    client,
    provider: { ...announced, on: () => () => {}, request: invoke },
    account: connected.accounts[0],
    networkHash: state.networkHash,
  });
  // The app asks Varial to sign a permit. The wallet types it from the
  // permit wallet's spec, and the user reviews it.
  const operationReviewPage = context.waitForEvent("page");
  const signingPermit = appWallet.signOperation(
    defineSignedOperation({ spec: permitSpec.spec }),
    {
      verifyingContract: permitWallet.address,
      blockExpiryHeight: (await client.getChainTip()).blockHeight + 100n,
      nonce: randomNonce(),
      body: {
        case: "Permit",
        value: [
          {
            token: NATIVE_TOKEN_ADDRESS,
            spender: publicAccount.address,
            amount: 2_000n,
          },
        ],
      },
    },
  );
  void signingPermit.catch(() => {});
  const operationReview = await operationReviewPage;
  await expect(
    operationReview.getByTestId("thruput-operation-type"),
  ).toHaveText("WalletRequest");
  await expect(
    operationReview.getByTestId("thruput-operation-request"),
  ).toContainText("amount: 2000");
  await saveScreenshot(operationReview, "approval-sign-operation");
  await operationReview.getByTestId("thruput-approval-confirm").click();
  const issue = permitMethod("SignedOp", "execute_signed_op").call({
    address: permitWallet.address,
    gasLimit: gasAmount(2_000_000n),
    args: await signingPermit,
  });
  const grantReviewPage = context.waitForEvent("page");
  const executing = appWallet.executeCallsAndWait(
    {
      gasLimit: gasAmount(10_000_000n),
      calls: [
        spend(
          mintToken(NATIVE_TOKEN_ADDRESS, {
            spender: publicAccount.address,
            amount: 3_000n,
          }),
          3_000n,
        ),
        issue,
        spend(returnedToken(issue).as("PermitGrant"), 2_000n),
      ],
    },
    { onSigned: () => {} },
  );
  void executing.catch(() => {});
  const grantReview = await grantReviewPage;
  await expect(grantReview.getByTestId("thruput-review-grant")).toHaveText([
    shortZ(toBase58(NATIVE_TOKEN_ADDRESS)),
  ]);
  await expect(grantReview.getByTestId("thruput-review-tokens")).toHaveText([
    "Grant 1",
    "Token 1 from call 2",
  ]);
  await saveScreenshot(grantReview, "approval-sign-grants");
  await grantReview.getByTestId("thruput-approval-confirm").click();
  const executed = await executing;
  appWallet.dispose();
  assert.equal(executed.values.length, 3);
  await expect
    .poll(grantBalance, { timeout: 30000 })
    .toBe(grantBalanceBefore + 5_000n);
  console.log(
    "PASS: an app gets a typed permit signed, then runs a batch with a minted grant and the permit's returned token, both shown in the review",
  );
  if (process.env.THRUPUT_COUNTER_ARTIFACT) {
    const deployment = prepareContractDeployment({
      deployer: publicAccount.address,
      contract: new Uint8Array(
        await readFile(process.env.THRUPUT_COUNTER_ARTIFACT),
      ),
    });
    const codecs = createContractCodecContext([]);
    const method = (name, args = [], result = ContractTypeKind.Void) =>
      defineContractMethod({
        interfaceName: "Counter",
        interfaceVersion: "0.1.0",
        abiName: name,
        publicName: name,
        entrypoint: deriveEntrypointID("Counter", "0.1.0", name),
        args: args.map((name) => ({
          abiName: name,
          publicName: name,
          type: { v: ContractTypeKind.U64 },
        })),
        returnType: { v: result },
        throws: [],
        codecs,
      });
    const initialize = method("initialize", ["initial_value"]);
    const increment = method("increment", ["amount"]);
    const get = method("get", [], ContractTypeKind.U64);
    const error = method("error", [], ContractTypeKind.U64);
    const readCommittedCounter = async (receipt) => {
      const deadline = Date.now() + 30000;
      // Receipt indexing may lead the independently refreshed view snapshot.
      for (;;) {
        try {
          return (
            await get.view({
              client,
              address: deployment.address,
              minStateBlockHeight: receipt.blockHeight,
            })
          ).value;
        } catch (error) {
          if (
            !isThruputError(error, "nativeRpcError") ||
            error.context.kind !== "stateHeightUnavailable"
          )
            throw error;
        }
        assert.ok(
          Date.now() < deadline,
          "view snapshot did not reach receipt height",
        );
        await delay(100);
      }
    };
    const deployed = await approveAndSubmit(
      await prepareTransaction(client, publicAccount, {
        invocation: defaultWalletAdapter.createDeploymentInvocation(
          publicAccount.address,
          deployment,
          {
            gasLimit: gasAmount(2_000_000n),
            amount: 10_000_000n,
            initializer: initialize.invocation(
              deployment.address,
              gasAmount(500_000n),
              { initial_value: 10n },
            ),
          },
        ),
        contractsToDeploy: [deployment.contract],
      }),
    );
    assert.equal(
      toHex0x(DefaultWallet.v0_1.deploy.decodeReceipt(deployed).value),
      toHex0x(deployment.address),
    );
    assert.equal(await readCommittedCounter(deployed), 10n);
    const batch = async (calls, success) =>
      approveAndSubmit(
        await prepareTransaction(client, publicAccount, {
          invocation: defaultWalletAdapter.createBatchRootInvocation(
            publicAccount.address,
            { gasLimit: gasAmount(2_000_000n), invocations: calls },
          ),
        }),
        success,
      );
    const incremented = await batch(
      [
        increment.invocation(deployment.address, gasAmount(500_000n), {
          amount: 2n,
        }),
        increment.invocation(deployment.address, gasAmount(500_000n), {
          amount: 3n,
        }),
      ],
      true,
    );
    assert.equal(await readCommittedCounter(incremented), 15n);
    const aborted = await batch(
      [
        increment.invocation(deployment.address, gasAmount(500_000n), {
          amount: 100n,
        }),
        error.invocation(deployment.address, gasAmount(500_000n)),
      ],
      false,
    );
    assert.equal(
      await readCommittedCounter(aborted),
      15n,
      "a later abort rolls back earlier batch calls",
    );
    console.log(
      "PASS: counter deployment with initialization, atomic two-call execution, and abort rollback",
    );
  }
  await assert.rejects(
    invoke({
      method: "submitTransaction",
      params: {
        account: account.address,
        networkHash: state.networkHash,
        signedTransaction: signed.signedTransaction,
      },
    }),
  );
  assert.deepEqual(await restartWorker(), connected);
  await callWallet("observe", {
    hash: signed.hash,
    networkHash: state.networkHash,
  });
  const recovered = (await callWallet("state")).outgoing.find(
    (item) => item.hash === signed.hash,
  );
  assert.equal(recovered.outcome, "confirmed");
  assert.equal(recovered.networkHash, state.networkHash);
  await expect
    .poll(
      async () => {
        // The provider transaction is a token transfer, so history
        // describes it as sent.
        return !!(await findHistoryRow(account.address, signed.hash, "sent"));
      },
      { timeout: 30000 },
    )
    .toBe(true);
  await wallet.close();
  const reopened = await context.newPage();
  await reopened.goto(`chrome-extension://${extensionId}/index.html#/`);
  await reopened.goto(
    `chrome-extension://${extensionId}/index.html#/thruput/activity`,
  );
  // Activity lists the provider transaction: its details show its hash.
  const shortSigned = `${signed.hash.slice(0, 6)}…${signed.hash.slice(-6)}`;
  const items = reopened.getByTestId("thruput-history-item");
  await items.first().waitFor();
  let foundSigned = false;
  for (let index = 0; index < (await items.count()) && !foundSigned; index++) {
    await items.nth(index).click();
    const detail = reopened.getByTestId("ThruputActivityDetail");
    await detail.waitFor();
    foundSigned = (await detail.innerText()).includes(shortSigned);
    await reopened.keyboard.press("Escape");
    await detail.waitFor({ state: "detached" });
  }
  assert.ok(foundSigned, "Activity lists the provider transaction");
  await invoke({ method: "disconnect" });
  assert.equal((await invoke({ method: "getSession" })).accounts.length, 0);
  passed = true;
  console.log(
    `PASS: isolated Chrome/${hosted ? "futurenet" : "localnet"} account, prototype recovery, funding, Send transfer, recipient balance, provider, signature verification, submission, receipt, indexed history, single-use approval, worker and popup recovery and disconnect${process.env.REQUIRE_THRUPUT_SIMULATION === "1" ? ", authorized simulation" : ""}`,
  );
} finally {
  await context?.close();
  await new Promise((accept) => site.close(accept));
  for (const relay of relays)
    if (relay.listening) await new Promise((accept) => relay.close(accept));
  if (node) {
    node.kill("SIGINT");
    await Promise.race([
      new Promise((accept) => node.once("exit", accept)),
      delay(10000),
    ]);
    if (node.exitCode === null) node.kill("SIGKILL");
  }
  if (passed) await rm(directory, { recursive: true, force: true });
  else
    console.error(
      "Failed-run wallet and recovery evidence retained at:",
      directory,
    );
}
