import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

// Read-only hosted qualification: a disposable, unfunded wallet discovers pools.
const profile = await mkdtemp(join(tmpdir(), "freighter-swap-discovery-"));
const build = resolve("extension/build");
const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  headless: false,
  args: [
    "--headless=new",
    `--disable-extensions-except=${build}`,
    `--load-extension=${build}`,
  ],
  viewport: { width: 360, height: 760 },
});
try {
  let [worker] = context.serviceWorkers();
  worker ||= await context.waitForEvent("serviceworker");
  const origin = `chrome-extension://${new URL(worker.url()).hostname}`;
  const page = await context.newPage();
  await page.goto(`${origin}/index.html#/welcome`);
  const account = await page.evaluate(async () => {
    const password = "disposable-discovery-password";
    await chrome.runtime.sendMessage({
      type: "CREATE_ACCOUNT",
      password,
      isOverwritingAccount: false,
    });
    const backup = await chrome.runtime.sendMessage({
      type: "SHOW_BACKUP_PHRASE",
      activePublicKey: null,
      password,
    });
    await chrome.runtime.sendMessage({
      type: "CONFIRM_MNEMONIC_PHRASE",
      mnemonicPhraseToConfirm: backup.mnemonicPhrase,
    });
    const { result } = await chrome.runtime.sendMessage({
      type: "THRUPUT_UI",
      action: "state",
    });
    return result.accounts[0].address;
  });
  const info = await page.evaluate(async (account) => {
    const response = await chrome.runtime.sendMessage({
      type: "THRUPUT_UI",
      action: "swapInfo",
      account,
    });
    if (response.error) throw new Error(response.error.message);
    return response.result;
  }, account);
  assert.equal(info.discoveryError, undefined);
  const smoke = info.pools.find(
    ({ deployment }) =>
      deployment.handler === "G7pBrBed2LzqK6edcr9DmkMMRpsDfeCy2ihv5CBYXjP6",
  );
  assert.ok(smoke, "factory enumeration finds the hosted smoke pool");
  assert.equal(smoke.deployment.network, "futurenet");
  assert.equal(
    smoke.deployment.networkHash,
    "6RgqYi69r94rCG1qKZ5NfCMAxonNAMXbDsFZMgGwgP2J",
  );
  assert.deepEqual(smoke.deployment.tokens, [
    {
      address: "527KTnvJzhZ7dzLVgc4nBzQq21LUebE8yYYANE3h2Vb2",
      symbol: "SMOKEA",
      decimals: 6,
    },
    {
      address: "8Ve9KGdBm3dULgf1ZFdsDn3zqyBQUhhemr2QexS3PRWR",
      symbol: "SMOKEB",
      decimals: 6,
    },
  ]);
  assert.deepEqual(
    smoke.balances,
    ["0", "0"],
    "live pool snapshot verifies contracts and balances",
  );
  await page.goto(`${origin}/index.html#/`);
  await page.evaluate(
    async ({ account, token }) => {
      const response = await chrome.runtime.sendMessage({
        type: "THRUPUT_UI",
        action: "addToken",
        account,
        token,
      });
      if (response.error) throw new Error(response.error.message);
    },
    { account, token: smoke.deployment.tokens[0].address },
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Show zero balances", exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("SMOKEA", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Show zero balances", exact: true })
    .click();
  const manualAsset = page
    .getByRole("listitem")
    .filter({ has: page.getByText("SMOKEA", { exact: true }) });
  await manualAsset.getByText("Token details", { exact: true }).click();
  await manualAsset
    .getByRole("button", { name: "Remove manual token entry", exact: true })
    .click();
  await expect(
    manualAsset.getByRole("button", {
      name: "Remove manual token entry",
      exact: true,
    }),
  ).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByText("SMOKEA", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Hide zero balances", exact: true })
    .click();
  const saved = await page.evaluate(
    async () =>
      (await chrome.storage.local.get("thruputWallet.v2"))["thruputWallet.v2"],
  );
  assert.ok(
    !saved.tokens[smoke.deployment.networkHash]?.some(
      (token) => token.address === smoke.deployment.tokens[0].address,
    ),
  );
  assert.ok(
    saved.discoveredTokens[smoke.deployment.networkHash].some(
      (token) => token.address === smoke.deployment.tokens[0].address,
    ),
  );
  await expect(
    page.getByRole("heading", { name: "Assets", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Loading balances…", { exact: true }),
  ).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("SMOKEA", { exact: true })).toHaveCount(0);
  await expect(page.getByText("SMOKEB", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByLabel("Asset", { exact: true })).toContainText(
    "SMOKEA",
  );
  await expect(page.getByLabel("Asset", { exact: true })).toContainText(
    "SMOKEB",
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Assets", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Loading balances…", { exact: true }),
  ).toHaveCount(0, { timeout: 30000 });
  await expect(
    page.getByRole("button", { name: "Show zero balances", exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("SMOKEA", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Swap", exact: true }).click();
  await expect(page.getByLabel("Pay asset", { exact: true })).toContainText(
    "SMOKEA",
    { timeout: 30000 },
  );
  await page
    .getByLabel("Pay asset", { exact: true })
    .selectOption(smoke.deployment.tokens[0].address);
  await page
    .getByLabel("Receive asset", { exact: true })
    .selectOption(smoke.deployment.tokens[1].address);
  await page.getByLabel("You pay", { exact: true }).fill("1");
  await expect(page.getByRole("alert")).toContainText(
    "Insufficient token balance",
    { timeout: 30000 },
  );
  await expect(
    page.getByRole("button", { name: "Swap", exact: true }),
  ).toBeDisabled();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  console.log(
    `PASS: Futurenet discovers ${info.pools.length} pool(s), hides zero-balance assets after reload while retaining Send and swap options, and rejects an unfunded swap`,
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
