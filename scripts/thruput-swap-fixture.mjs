import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { open, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import {
  createThruputClient,
  localnet,
  HttpTransport,
  createPubkeyAccount,
  PrivateKeySigner,
  createWalletClient,
  addressFromBase58,
  toBase58,
  parseUnits,
} from "@thruputchain/client";
import { ERC20 } from "@thruputchain/client/contracts";
import { gasAmount } from "@thruputchain/protocol";
import {
  swapStateDirectory,
  swapFixturePointer,
} from "./helpers/thruput-swap-state.mjs";

const pointer = swapFixturePointer;
const script = fileURLToPath(import.meta.url);
const delay = (ms) => new Promise((accept) => setTimeout(accept, ms));
const command = process.argv[2] || "status";
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const save = (path, data) =>
  writeFile(path, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });

if (command === "start") {
  const previous = await json(pointer).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (previous) {
    const cmdline = await readFile(
      `/proc/${previous.pid}/cmdline`,
      "utf8",
    ).catch(() => "");
    if (cmdline.includes(script) && cmdline.includes(previous.directory)) {
      console.log(JSON.stringify(previous));
      process.exit(0);
    }
  }
  for (const name of [
    "THRUPUT_EXAMPLES_ROOT",
    "THRUPUT_CLI",
    "THRUPUT_DEVNODE_BINARY",
    "THRUPUT_SWAP_ARTIFACT_ROOT",
  ])
    assert.ok(
      process.env[name]?.startsWith("/"),
      `Set ${name} to an absolute path`,
    );
  await mkdir(swapStateDirectory, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(swapStateDirectory, "freighter-swap-"));
  const log = await open(join(directory, "session.log"), "a", 0o600);
  const child = spawn(process.execPath, [script, "serve", directory], {
    detached: true,
    stdio: ["ignore", log.fd, log.fd],
    env: process.env,
  });
  child.unref();
  await log.close();
  const info = { directory, pid: child.pid };
  await save(pointer, info);
  console.log(JSON.stringify(info));
} else if (command === "status") {
  const info = await json(pointer);
  const state = await json(join(info.directory, "ready.json")).catch(
    (error) => {
      if (error.code === "ENOENT")
        return { status: "starting", log: join(info.directory, "session.log") };
      throw error;
    },
  );
  console.log(JSON.stringify({ ...info, ...state }, null, 2));
} else if (command === "stop") {
  const info = await json(pointer);
  const cmdline = await readFile(`/proc/${info.pid}/cmdline`, "utf8").catch(
    () => "",
  );
  assert.ok(
    cmdline.includes(script) &&
      cmdline.includes("serve") &&
      cmdline.includes(info.directory),
    "Recorded process is not this fixture",
  );
  process.kill(info.pid, "SIGTERM");
} else if (command === "fund") {
  const info = await json(pointer);
  const state = await json(join(info.directory, "ready.json"));
  assert.equal(state.status, "ready");
  const recipient = addressFromBase58(process.argv[3]);
  const key = await readFile(join(state.seedDirectory, "signer.key"));
  const account = createPubkeyAccount({
    signer: new PrivateKeySigner(new Uint8Array(key)),
  });
  key.fill(0);
  const client = await createThruputClient({
    cluster: localnet({ rpcUrl: state.rpcUrl }),
    transport: new HttpTransport(state.rpcUrl),
  });
  assert.equal(
    toBase58((await client.getNetworkInfo({})).networkHash),
    state.deployment.networkHash,
  );
  const wallet = createWalletClient({ client, account });
  await client.requestAirdrop({ recipient: account.address });
  await client.requestAirdrop({ recipient });
  for (const token of state.deployment.tokens) {
    const result = await wallet.executeAndWait({
      invocation: ERC20.v0_1.transfer.invocation(
        addressFromBase58(token.address),
        gasAmount(1_000_000n),
        {
          receiver: recipient,
          amount: parseUnits("100", token.decimals),
        },
      ),
      gasLimit: gasAmount(2_000_000n),
    });
    console.log(
      `Funded 100 ${token.symbol}: ${toBase58(result.transactionHash)}`,
    );
  }
} else if (command === "serve") {
  const directory = resolve(process.argv[3]);
  const examples = process.env.THRUPUT_EXAMPLES_ROOT;
  const require = createRequire(join(examples, "package.json"));
  const children = new Set();
  const servers = [];
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: join(directory, "config"),
    XDG_CACHE_HOME: join(directory, "cache"),
    XDG_DATA_HOME: join(directory, "data"),
  };
  const seedKey = randomBytes(32);
  const seedAccount = createPubkeyAccount({
    signer: new PrivateKeySigner(seedKey),
  });
  await writeFile(join(directory, "signer.key"), seedKey, { mode: 0o600 });
  seedKey.fill(0);
  env.SEED_RECIPIENT = toBase58(seedAccount.address);
  const start = (bin, args, overrides = {}) => {
    const child = spawn(bin, args, {
      cwd: examples,
      env: { ...env, ...overrides },
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.add(child);
    child.on("exit", () => children.delete(child));
    let output = "";
    child.stdout.on("data", (bytes) => {
      output += bytes;
      process.stdout.write(bytes);
    });
    child.stderr.on("data", (bytes) => process.stderr.write(bytes));
    child.on("error", (error) => console.error(error.message));
    return { child, output: () => output };
  };
  const run = async (app, phase) => {
    const proc = start(process.execPath, [
      "--import",
      require.resolve("tsx"),
      join(examples, "apps", app, "scripts", `${phase}.ts`),
    ]);
    const code = await new Promise((accept, reject) => {
      proc.child.once("error", reject);
      proc.child.once("exit", accept);
    });
    assert.equal(code, 0, `${app} ${phase} failed`);
    return proc.output();
  };
  const close = async () => {
    for (const server of servers) await server.close();
    for (const child of children) child.kill("SIGINT");
    for (let i = 0; i < 100 && children.size; i++) await delay(100);
    for (const child of children) child.kill("SIGKILL");
  };
  process.once("SIGTERM", () => {
    void close().finally(() => process.exit(0));
  });
  process.once("SIGINT", () => {
    void close().finally(() => process.exit(0));
  });
  try {
    const node = start(process.env.THRUPUT_CLI, [
      "--non-interactive",
      "--json",
      "node",
      "--port",
      process.env.THRUPUT_LOCAL_RPC_PORT || "9545",
      "--ramdb-bytes",
      "512M",
      "--hog-devnode-binary",
      process.env.THRUPUT_DEVNODE_BINARY,
    ]);
    let startup;
    for (let i = 0; i < 120; i++) {
      assert.equal(node.child.exitCode, null, "Local node exited");
      try {
        startup = JSON.parse(node.output());
      } catch {}
      if (startup?.data?.runtimeManifest?.path) break;
      await delay(250);
    }
    assert.ok(
      startup?.data?.runtimeManifest?.path,
      "Node did not publish a runtime manifest",
    );
    const rpcUrl = startup.data.rpcUrl;
    assert.equal(typeof rpcUrl, "string", "Node did not publish rpcUrl");
    Object.assign(env, {
      THRUPUT_RPC_URL: rpcUrl,
      THRUPUT_RUNTIME_MANIFEST: startup.data.runtimeManifest.path,
    });
    for (const [app, prefix] of [
      ["token-launchpad", "LAUNCHPAD"],
      ["swap", "SWAP"],
    ]) {
      Object.assign(env, {
        [`${prefix}_APP_ENV`]: join(directory, `${prefix}.env`),
        [`${prefix}_ARTIFACT_ROOT`]: process.env.THRUPUT_SWAP_ARTIFACT_ROOT,
        [`${prefix}_APP_PUBLIC_DIR`]: join(directory, app, "public"),
      });
      await run(app, "setup-local");
    }
    const { createServer } = await import(
      pathToFileURL(require.resolve("vite"))
    );
    for (const [app, prefix, port] of [
      ["token-launchpad", "LAUNCHPAD", 5173],
      ["swap", "SWAP", 5174],
    ]) {
      const root = join(examples, "apps", app);
      const settings = parseEnv(
        await readFile(env[`${prefix}_APP_ENV`], "utf8"),
      );
      for (const filename of [
        ".env",
        ".env.local",
        ".env.freighter-swap",
        ".env.freighter-swap.local",
      ]) {
        const previous = await readFile(join(root, filename), "utf8")
          .then(parseEnv)
          .catch((error) => {
            if (error.code === "ENOENT") return {};
            throw error;
          });
        for (const key of Object.keys(previous)) process.env[key] = "";
      }
      Object.assign(process.env, settings, {
        TOKEN_REGISTRY_DB_PATH: join(directory, "token-registry.sqlite"),
        POOL_REGISTRY_DB_PATH: join(directory, "pool-registry.sqlite"),
        VITE_TOKEN_DISCOVERY_ENABLED: "false",
      });
      const server = await createServer({
        root,
        mode: "freighter-swap",
        publicDir: env[`${prefix}_APP_PUBLIC_DIR`],
        cacheDir: join(directory, app, "vite-cache"),
        server: { host: "127.0.0.1", port, strictPort: true, open: false },
      });
      await server.listen();
      servers.push(server);
    }
    env.LAUNCHPAD_REGISTRY_URL = "http://127.0.0.1:5173";
    const output = await run("swap", "seed");
    const resultLine = output
      .split("\n")
      .find((line) => line.startsWith("Seed result: "));
    assert.ok(resultLine, "Seeder did not publish its result");
    const seeded = JSON.parse(resultLine.slice("Seed result: ".length));
    assert.equal(seeded.recipient, env.SEED_RECIPIENT);
    const swap = parseEnv(await readFile(env.SWAP_APP_ENV, "utf8"));
    const { tsImport } = await import(
      pathToFileURL(require.resolve("tsx/esm/api"))
    );
    const { SwapFactory } = await tsImport(
      pathToFileURL(
        join(examples, "apps/swap/src/contracts/generated/swap-factory.ts"),
      ).href,
      import.meta.url,
    );
    const client = await createThruputClient({
      transport: new HttpTransport(rpcUrl),
    });
    const pool = (
      await SwapFactory.v0_1.poolAddresses.view({
        client,
        address: addressFromBase58(swap.VITE_SWAP_FACTORY_ADDRESS),
        args: {
          tokenA: addressFromBase58(seeded.tokens[0]),
          tokenB: addressFromBase58(seeded.tokens[1]),
        },
      })
    ).value;
    assert.equal(toBase58(pool.handler), seeded.pool.handler);
    const deployment = {
      version: 1,
      network: "localnet",
      networkHash: swap.VITE_THRUPUT_NETWORK_ID,
      factory: swap.VITE_SWAP_FACTORY_ADDRESS,
      router: swap.VITE_SWAP_ROUTER_ADDRESS,
      handler: toBase58(pool.handler),
      driver: toBase58(pool.driver),
      tokens: seeded.tokens
        .map((address, index) => ({
          address,
          symbol: ["gUSD", "gEUR"][index],
          decimals: 6,
        }))
        .sort((a, b) =>
          Buffer.compare(
            addressFromBase58(a.address),
            addressFromBase58(b.address),
          ),
        ),
    };
    await save(join(directory, "deployment.json"), deployment);
    await save(join(directory, "ready.json"), {
      status: "ready",
      rpcUrl,
      swapUrl: "http://127.0.0.1:5174",
      launchpadUrl: env.LAUNCHPAD_REGISTRY_URL,
      seedDirectory: directory,
      deployment,
    });
    console.log(`Fixture ready: ${directory}`);
  } catch (error) {
    console.error(error);
    await save(join(directory, "ready.json"), {
      status: "failed",
      message: error.message,
    });
    await close();
    process.exitCode = 1;
  }
} else throw new Error("Use start, status, fund ADDRESS, or stop");
