import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { chromium, expect } from "@playwright/test";
import {
  createThruputClient,
  HttpTransport,
  addressFromBase58,
  hashFromBase58,
} from "@thruputchain/client";
import { ERC20 } from "@thruputchain/client/contracts";
import { testExternalSwapApp } from "./helpers/thruput-swap-app.mjs";
import {
  swapStateDirectory,
  swapFixturePointer,
} from "./helpers/thruput-swap-state.mjs";

const root = resolve(".");
const pointer = JSON.parse(await readFile(swapFixturePointer, "utf8"));
const fixture = JSON.parse(
  await readFile(join(pointer.directory, "ready.json"), "utf8"),
);
assert.equal(fixture.status, "ready");
const profile = await mkdtemp(
  join(swapStateDirectory, "freighter-native-swap-"),
);
const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  headless: false,
  args: [
    "--headless=new",
    `--disable-extensions-except=${root}/extension/build`,
    `--load-extension=${root}/extension/build`,
  ],
  viewport: { width: 360, height: 760 },
});
try {
  let [worker] = context.serviceWorkers();
  worker ||= await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).hostname;
  const wallet = await context.newPage();
  wallet.on("pageerror", (error) =>
    console.error("Wallet error:", error.message),
  );
  await wallet.goto(`chrome-extension://${extensionId}/index.html#/welcome`);
  const address = await wallet.evaluate(async () => {
    const password = "disposable-native-swap-password";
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
    const network = await chrome.runtime.sendMessage({
      type: "THRUPUT_UI",
      action: "network",
      network: "localnet",
    });
    if (network.error) throw new Error(network.error.message);
    const { result } = await chrome.runtime.sendMessage({
      type: "THRUPUT_UI",
      action: "state",
    });
    return result.accounts[0].address;
  });
  const call = (action, fields = {}) =>
    wallet.evaluate(
      async ({ action, fields, address }) => {
        const response = await chrome.runtime.sendMessage({
          type: "THRUPUT_UI",
          action,
          account: address,
          ...fields,
        });
        if (response.error) throw new Error(response.error.message);
        return response.result;
      },
      { action, fields, address },
    );
  execFileSync(
    process.execPath,
    [join(root, "scripts/thruput-swap-fixture.mjs"), "fund", address],
    { stdio: "inherit" },
  );
  const client = await createThruputClient({
    transport: new HttpTransport(fixture.rpcUrl),
  });
  const balance = async (token, minHeight = 0n) => {
    for (let i = 0; i < 100; i++) {
      const view = await ERC20.v0_1.getBalanceOf.view({
        client,
        address: addressFromBase58(token.address),
        args: { addr: addressFromBase58(address) },
      });
      if (view.stateBlockHeight >= minHeight) return view.value;
      await new Promise((accept) => setTimeout(accept, 100));
    }
    throw new Error("Balance snapshot did not reach the execution height");
  };
  await testExternalSwapApp(context, fixture);
  const externalHash = (await call("state")).outgoing.at(-1).hash;
  const externalReceipt = await client.waitForTransactionReceipt(
    hashFromBase58(externalHash),
  );
  assert.equal(
    await balance(fixture.deployment.tokens[0], externalReceipt.blockHeight),
    99_000_000n,
  );
  await wallet.goto(`chrome-extension://${extensionId}/index.html#/`);
  assert.ok(
    (await call("swapInfo")).pools.some((pool) => pool.balances !== null),
    "local swap deployment is verified",
  );
  await wallet.getByRole("button", { name: "Swap", exact: true }).click();
  await wallet
    .getByLabel("Pay asset", { exact: true })
    .selectOption(fixture.deployment.tokens[0].address);
  await wallet
    .getByLabel("Receive asset", { exact: true })
    .selectOption(fixture.deployment.tokens[1].address);
  await wallet.getByLabel("You pay", { exact: true }).fill("1");
  await expect(wallet.getByLabel("You receive", { exact: true })).toHaveValue(
    /^\d/,
  );
  const firstOutput = await wallet
    .getByLabel("You receive", { exact: true })
    .inputValue();
  await wallet.getByLabel("You pay", { exact: true }).fill("2");
  await expect(wallet.getByLabel("You receive", { exact: true })).toHaveValue(
    /^\d/,
  );
  assert.notEqual(
    await wallet.getByLabel("You receive", { exact: true }).inputValue(),
    firstOutput,
  );
  await wallet.getByLabel("You pay", { exact: true }).fill("1");
  await expect(
    wallet.getByRole("button", { name: "Swap", exact: true }),
  ).toBeEnabled();
  assert.equal(
    await wallet
      .getByRole("button", { name: "Review swap", exact: true })
      .count(),
    0,
  );
  assert.ok(
    (await wallet
      .getByLabel("Receive asset", { exact: true })
      .locator("option")
      .count()) >= 2,
  );
  await wallet
    .getByText(
      "Swap authorizes the token allowance shown and one separate queue-processing transaction.",
      { exact: true },
    )
    .waitFor();
  await wallet.screenshot({
    path: join(pointer.directory, "native-swap-live-quote.png"),
    fullPage: true,
  });
  const pages = context.pages().length;
  await wallet.getByRole("button", { name: "Swap", exact: true }).click();
  try {
    await wallet
      .getByRole("heading", { name: "Swap completed", exact: true })
      .waitFor({ timeout: 90000 });
  } catch (error) {
    console.error(await wallet.locator("body").innerText());
    console.error(JSON.stringify(await call("swapInfo")));
    throw error;
  }
  assert.equal(
    context.pages().length,
    pages,
    "one Swap action covers both transactions",
  );
  const { records } = await call("swapInfo");
  assert.equal(records.length, 1);
  assert.equal(records[0].phase, "completed");
  assert.ok(records[0].processingHashes.length <= 1);
  assert.ok(records[0].requestId);
  assert.ok(records[0].executionHash);
  assert.ok(records[0].enqueueHash !== records[0].processingHashes[0]);
  const nativeReceipt = await client.waitForTransactionReceipt(
    hashFromBase58(records[0].executionHash),
  );
  assert.equal(
    await balance(fixture.deployment.tokens[0], nativeReceipt.blockHeight),
    98_000_000n,
  );
  assert.ok(
    (await balance(fixture.deployment.tokens[1], nativeReceipt.blockHeight)) >
      100_000_000n,
  );
  for (const width of [360, 800]) {
    await wallet.setViewportSize({ width, height: 760 });
    assert.equal(
      await wallet.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await wallet.screenshot({
      path: join(pointer.directory, `native-swap-success-${width}.png`),
      fullPage: true,
    });
  }
  await wallet.reload();
  await wallet.getByRole("button", { name: "Swap", exact: true }).click();
  await wallet
    .getByRole("heading", { name: "Swap completed", exact: true })
    .waitFor();
  // Lock on the durable enqueue checkpoint, before the follow-up may be signed.
  await wallet.evaluate(() => {
    let armed = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      const records = changes["thruputWallet.v2"]?.newValue?.swaps;
      if (
        armed &&
        area === "local" &&
        records?.some(
          (record) =>
            record.phase === "queued" && record.processing.length === 0,
        )
      ) {
        armed = false;
        void chrome.runtime.sendMessage({ type: "SIGN_OUT" });
      }
    });
  });
  await wallet.getByLabel("You pay", { exact: true }).fill("1");
  await expect(
    wallet.getByRole("button", { name: "Swap", exact: true }),
  ).toBeEnabled();
  await wallet.getByRole("button", { name: "Swap", exact: true }).click();
  await wallet.getByRole("button", { name: "Unlock", exact: true }).waitFor();
  const paused = await wallet.evaluate(async () => {
    const data = (await chrome.storage.local.get("thruputWallet.v2"))[
      "thruputWallet.v2"
    ];
    const record = data.swaps.at(-1);
    return {
      id: record.id,
      phase: record.phase,
      hash: record.enqueue?.hash,
      processing: record.processing.length,
    };
  });
  assert.equal(paused.phase, "queued");
  assert.notEqual(
    paused.id,
    records[0].id,
    "the recovery case is a second swap",
  );
  assert.equal(paused.processing, 0);
  const devtools = await context.newCDPSession(wallet);
  const versions = new Map();
  devtools.on("ServiceWorker.workerVersionUpdated", ({ versions: updates }) => {
    for (const version of updates) versions.set(version.versionId, version);
  });
  await devtools.send("ServiceWorker.enable");
  let activeVersion;
  for (let i = 0; i < 50; i++) {
    activeVersion = [...versions.values()].find(
      (version) =>
        version.scriptURL.includes(extensionId) &&
        version.runningStatus === "running",
    );
    if (activeVersion) break;
    await new Promise((accept) => setTimeout(accept, 100));
  }
  assert.ok(activeVersion, "DevTools identifies the running extension worker");
  await devtools.send("ServiceWorker.stopWorker", {
    versionId: activeVersion.versionId,
  });
  for (
    let i = 0;
    i < 50 &&
    versions.get(activeVersion.versionId)?.runningStatus !== "stopped";
    i++
  )
    await new Promise((accept) => setTimeout(accept, 100));
  assert.equal(
    versions.get(activeVersion.versionId)?.runningStatus,
    "stopped",
    "the original extension worker was terminated",
  );
  await wallet
    .locator('input[type="password"]')
    .fill("disposable-native-swap-password");
  await wallet.getByRole("button", { name: "Unlock", exact: true }).click();
  await wallet.getByRole("button", { name: "Swap", exact: true }).click();
  await wallet
    .getByRole("button", { name: "Review queue processing", exact: true })
    .waitFor();
  const beforeResume = (await call("swapInfo")).records.find(
    (record) => record.id === paused.id,
  );
  assert.equal(beforeResume.enqueueHash, paused.hash);
  assert.equal(
    beforeResume.processingHashes.length,
    0,
    "unlock/restart does not restore signing authorization",
  );
  await wallet
    .getByRole("button", { name: "Review queue processing", exact: true })
    .click();
  await wallet
    .getByRole("button", { name: "Confirm queue processing", exact: true })
    .click();
  let recovered;
  for (let i = 0; i < 200; i++) {
    const current = (await call("swapInfo")).records.find(
      (record) => record.id === paused.id,
    );
    if (current?.phase === "completed") {
      recovered = current;
      break;
    }
    await new Promise((accept) => setTimeout(accept, 200));
  }
  assert.ok(
    recovered,
    "the original queued swap completes after explicit resume",
  );
  assert.equal(recovered.enqueueHash, paused.hash);
  // Another permissionless crank may finish the request before our resume signs.
  assert.ok(recovered.processingHashes.length <= 1);
  const execution = await client.waitForTransactionReceipt(
    hashFromBase58(recovered.executionHash),
  );
  assert.equal(
    await balance(fixture.deployment.tokens[0], execution.blockHeight),
    97_000_000n,
  );
  console.log(
    "PASS: real lock and worker termination after enqueue; explicit resume processes the original request without another swap submission",
  );
  // Exercise the local-only build gate without contacting hosted Futurenet.
  await wallet.evaluate(async () => {
    const data = (await chrome.storage.local.get("thruputWallet.v2"))[
      "thruputWallet.v2"
    ];
    data.network = "futurenet";
    data.networkHash = "6RgqYi69r94rCG1qKZ5NfCMAxonNAMXbDsFZMgGwgP2J";
    await chrome.storage.local.set({ "thruputWallet.v2": data });
  });
  assert.equal((await call("swapInfo")).pools.length, 0);
  console.log(
    "PASS: native live quote and direct Swap action, two persisted transactions, correlated execution, balances, popup recovery, and Futurenet gating",
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
