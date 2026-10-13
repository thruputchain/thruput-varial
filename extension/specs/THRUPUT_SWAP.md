# Thruput wallet swaps

Tracking: GH-498, under GH-484.

## Scope

The first integration supports exact-input swaps in one configured demo ERC20
pool. It does not include pool creation or liquidity management. Normal builds
keep localnet swaps disabled. Development builds can load a public deployment
file through `THRUPUT_LOCAL_SWAP_CONFIG`. Production and beta builds ignore that
override. Devnet activation remains a separate deployment/qualification step.

## Authorization and execution

One wallet review authorizes a fixed input amount, minimum output, recipient,
allowance adjustment, and one follow-up queue-processing transaction. The
background constructs both transactions. Approval plus enqueue is atomic;
processing is submitted only after enqueue commitment. The wallet confirms a
swap only from its correlated terminal contract event, not an enqueue or crank
receipt alone.

Quotes are short-lived and bound to the account, network, deployment, and session.
Before signing, the background checks the deployment again and rejects changed
allowances or a quote below the reviewed minimum. A lock, account/network change,
or worker restart revokes in-memory execution authorization. Public recovery
records remain. Resuming queue processing requires a new explicit confirmation;
it never recreates the enqueue transaction.

## Recovery

Persist signed transaction hashes before broadcast. Unknown submission outcomes
remain blocked while the original hash is observed. A failed processing
transaction does not mean the swap failed: its request may still be queued.
Observe terminal events by request ID and retain original deployment identity.
Do not infer completion from balance changes or automatically replace uncertain
transactions. An unresolved swap blocks another swap using either of the same
tokens on that network. Records from an older deployment with different token
addresses remain visible without blocking a fresh local deployment.

An explicit recovery confirmation can resend the original signed bytes while
they are valid. It does not create a replacement swap. Stored transaction bodies
are checked against the recorded intent before any recovery action.

## Reference and local fixture

Contract bindings and quote rules follow `groundhog-examples` and client 0.17.0.
The local fixture builds/deploys the matching contracts, seeds gUSD/gEUR liquidity,
and runs the existing apps with isolated configuration and databases. It never
overwrites an existing app environment or imports tooling keys into the wallet.

The existing swap app has been exercised with Freighter: discovery/connect,
approval/enqueue batch, separate processing approval, terminal execution, and
both token balances were verified against the real local node.

## Local preview commands

Run these from the Freighter repository. The fixture currently targets Linux and
requires the existing examples checkout and its installed npm dependencies.

```sh
export THRUPUT_EXAMPLES_ROOT="$HOME/Work/groundhog-examples"
export THRUPUT_CLI="$HOME/Work/groundhog-rpc/target/release/thruput"
export THRUPUT_DEVNODE_BINARY="$HOME/.cache/thruput/toolchain/hog-devnode/0.1.31-rc.2/x86_64-unknown-linux-gnu/hog-devnode"
export THRUPUT_SWAP_ARTIFACT_ROOT=/tmp/freighter-swap-contracts/thruput
```

Build `erc20`, `standard-token`, `standard-token-factory`, `swap-factory`,
`swap-router`, `swap-handler`, and `swap-driver` from the examples repository
using the compatible CLI. For each package:

```sh
"$THRUPUT_CLI" build -p PACKAGE --target-dir /tmp/freighter-swap-contracts -- --locked
```

Ports 9545, 5173, and 5174 must be free. Start the fixture and inspect its progress:

```sh
node scripts/thruput-swap-fixture.mjs start
node scripts/thruput-swap-fixture.mjs status
```

The start command prints its working directory and supervisor PID. Provisioning
progress is in `session.log` there. Status reports `ready` when contracts, apps,
tokens, and liquidity are available. Repeating start reuses an active fixture.
Existing app environment files and registries are not overwritten.
State defaults to the OS temporary directory under `freighter-thruput-swap`.
Set `THRUPUT_SWAP_STATE_DIR` to use another directory; use the same value for
start, status, fund, stop, and the browser test.

Use the reported directory's public `deployment.json` to build the local preview:

```sh
THRUPUT_LOCAL_SWAP_CONFIG=/absolute/reported/directory/deployment.json \
INDEXER_URL=http://127.0.0.1:8000 INDEXER_V2_URL=http://127.0.0.1:8001 \
corepack yarn build:extension
```

Reload the unpacked extension, select Localnet, and copy its Thruput address.
Fund that address with native test tokens and 100 each of the seeded demo tokens:

```sh
node scripts/thruput-swap-fixture.mjs fund 0xYOUR_ADDRESS
```

Open Swap, start with 1 gUSD, review the minimum received, and confirm. The wallet
tracks both assets after confirmation. The hosted local Swap app is available at
`http://127.0.0.1:5174`; Launchpad is at `http://127.0.0.1:5173`.

The automated check creates its own disposable browser wallet. It exercises the
existing Swap app, the native swap flow, receipt-height-qualified balances,
popup recovery, lock after enqueue, actual service-worker termination, and
explicit processing resume with the original enqueue hash:

```sh
node scripts/test-thruput-swap.mjs
```

Stop only this fixture's services with:

```sh
node scripts/thruput-swap-fixture.mjs stop
```

The node is ephemeral. Starting a new fixture requires a new deployment file and
wallet rebuild. Keep unresolved records from the old deployment; they do not
authorize replacement transactions. Fixture state includes a private tooling
signer outside the browser/public asset directories and must not be committed.

## Binding compatibility

Use the generated ERC20 allowance binding, not the older bundled client 0.17.0
binding: the bundled `adjustAllowance` has an additional `exclusive` argument
that is absent from these deployed contracts. The generated invocation builders
are also used to validate stored recovery intent against the signed body.
