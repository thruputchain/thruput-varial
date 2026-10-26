# Thruput wallet swaps

Tracking: GH-498, under GH-484.

## Scope

The integration supports exact-input swaps across direct ERC20 pools.
Both asset selectors show the union of their tokens. A pair without a discovered or configured
direct pool cannot be submitted; multi-hop routing is not included. The local
fixture starts with gUSD/gEUR. Pool creation and liquidity management are not part
of the wallet. Normal builds
keep localnet swaps disabled. Development builds can load a public deployment
file through `THRUPUT_LOCAL_SWAP_CONFIG`. Production and beta builds ignore that
override. Futurenet pools are discovered on-chain in all builds.

### Futurenet discovery

Freighter pins these deployment roots:

- Network hash: `6RgqYi69r94rCG1qKZ5NfCMAxonNAMXbDsFZMgGwgP2J`
- Factory: `HCBLczLgfXv6fwqCPCeHTGK8xpBLzSBcgVC5zAYdFHQv`
- Router: `5aBkiRuFiDADVgxqf1JJnJ9v2LQNUvDFfD9pgqcHbBCs`

Discovery verifies the factory/router links, then reads `allPairsLength`,
`pairAt`, and `poolAddresses`. Token symbols and decimals come from the token
contracts. No swap-app registry or retained event history is required.

New pools in this factory appear on the next refresh after the 30-second cache
expires. The swap screen refreshes after each read, with a three-second delay.
Creating claimable tokens alone does not add routes: create a pool and provide
liquidity for each direct pair you want to support. A different factory requires
a wallet configuration change.

Portfolio refresh also adds discovered pool tokens to the wallet's token list
and Send selector. The list combines the native token, discovered tokens, and
manually added tokens. The Assets view hides confirmed zero balances but keeps
tokens tracked; funded tokens appear after a balance refresh. Failed balance
reads remain visible as unavailable. The shared catalog combines tokens
by address and network hash. **Show zero balances** reveals hidden rows and their
manual-token removal controls; zero balances are hidden again when the wallet
page reloads. Manual metadata takes
precedence. Discovered tokens are stored separately from the manual-token limit
and remain listed if a pool disappears or discovery fails. They do not require a
first swap or manual import, and automatic listing is not a verification badge.

Discovery scans at most 128 pools, with four concurrent pair reads. Invalid or
inconsistent catalog data fails the scan rather than returning a partial list.
Expired discovery data is not used after a failed refresh. Recovery records stay
visible. Quotes and signing verify live pool addresses, metadata, balances,
allowances, and reserves even when discovery uses cached data.

Hosted read-only qualification:

```sh
node scripts/test-thruput-swap-discovery.mjs
```

This test creates a disposable, unfunded Chrome wallet. It verifies discovery of
SMOKEA/SMOKEB, live pool snapshots, asset selectors, and rejection of a swap with
insufficient funds. It does not submit a funded Futurenet swap.

### Adding Localnet pools to the wallet configuration

Deployment identifiers must be case-sensitive base58, including the network
hash. Regenerate pre-base58 fixture files against a fresh local node. The
version-1 single-pool shape remains supported. For multiple
pools, use a version-2 catalog whose `pools` array contains full version-1
deployment objects:

```json
{
  "version": 2,
  "pools": [
    {
      "version": 1,
      "network": "localnet",
      "networkHash": "...",
      "factory": "<base58 address>",
      "router": "<base58 address>",
      "handler": "<base58 address>",
      "driver": "<base58 address>",
      "tokens": [
        { "address": "<base58 address>", "symbol": "gUSD", "decimals": 6 },
        { "address": "<base58 address>", "symbol": "gEUR", "decimals": 6 }
      ]
    }
  ]
}
```

Replace the placeholders with deployed addresses and retain ascending token
decoded-byte address order inside each pool, not base58 text order. Add another complete pool entry for each pair,
then rebuild with this file as `THRUPUT_LOCAL_SWAP_CONFIG`. Both dropdowns include
every distinct token address in the catalog. Shared tokens must have consistent
metadata, and each pair must have one configured route. The catalog is bounded
to 16 pools. Pool contracts and token metadata are verified before quoting or
signing; temporarily unavailable pools cannot be submitted.

## Authorization and execution

The Swap action authorizes the displayed input amount, minimum output, recipient,
allowance adjustment, and one follow-up queue-processing transaction. The
background constructs both transactions. Approval plus enqueue is atomic;
processing is submitted only after enqueue commitment. The wallet confirms a
swap only from its correlated terminal contract event, not an enqueue or crank
receipt alone.

Quotes are short-lived and bound to the account, network, deployment, and session.
The output updates after a 250 ms typing debounce and refreshes every 10 seconds.
Outdated responses cannot replace a newer quote. The button is disabled during
quote changes or expiry. Details appear below Swap on the same screen; there is
no separate review page.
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

Contract bindings follow `thruput-examples` PR #142 and client 0.22.1 with protocol
0.18.0. The checked-in bindings match the generated files in that release.
The local fixture deploys matching contract artifacts, seeds gUSD/gEUR liquidity,
and runs the existing apps with isolated configuration and databases. It never
overwrites an existing app environment or imports tooling keys into the wallet.

The existing swap app has been exercised with Freighter: discovery/connect,
approval/enqueue batch, separate processing approval, terminal execution, and
both token balances were verified against the real local node.

## Local preview commands

Run these from the Freighter repository. The fixture currently targets Linux and
requires the existing examples checkout and its installed npm dependencies.

```sh
export THRUPUT_EXAMPLES_ROOT="$HOME/Work/thruput-examples"
export THRUPUT_CLI=/absolute/path/to/thruput
export THRUPUT_DEVNODE_BINARY="$HOME/.cache/thruput/toolchain/hog-devnode/0.1.31-rc.11/x86_64-unknown-linux-gnu/hog-devnode"
export THRUPUT_SWAP_ARTIFACT_ROOT=/tmp/opencode/freighter-swap-contracts/thruput
```

Build `erc20`, `standard-token`, `standard-token-factory`, `swap-factory`,
`swap-router`, `swap-handler`, and `swap-driver` from the examples repository
using the compatible CLI. For each package:

```sh
"$THRUPUT_CLI" build -p PACKAGE --target-dir /tmp/opencode/freighter-swap-contracts -- --locked
```

Ports 9545, 5173, and 5174 must be free. Start the fixture and inspect its progress:

Use CLI 0.33.0 and RPC wire 14. To use a different RPC port, set
`THRUPUT_LOCAL_RPC_PORT=19545` for the fixture and
`THRUPUT_LOCAL_RPC_URL=http://127.0.0.1:19545` for the extension build.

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
The fixture creates its own recipient key, passes its public address through
`SEED_RECIPIENT`, and reads the seeder's public `Seed result` output. It does not
depend on a saved examples wallet or seed journal.

Use the reported directory's public `deployment.json` to build the local preview:

```sh
THRUPUT_LOCAL_SWAP_CONFIG=/absolute/reported/directory/deployment.json \
INDEXER_URL=http://127.0.0.1:8000 INDEXER_V2_URL=http://127.0.0.1:8001 \
corepack yarn build:extension
```

Reload the unpacked extension, select Localnet, and copy its Thruput address.
Fund that address with native test tokens and 100 each of the seeded demo tokens:

```sh
node scripts/thruput-swap-fixture.mjs fund YOUR_BASE58_ADDRESS
```

Open Swap, start with 1 gUSD, check the live output and minimum received, and press
Swap. The wallet
tracks both assets after confirmation. The hosted local Swap app is available at
`http://127.0.0.1:5174`; Launchpad is at `http://127.0.0.1:5173`.

The automated check creates its own disposable browser wallet. It exercises the
existing Swap app, the native live-quote flow, receipt-height-qualified balances,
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

Use bindings generated from the deployed contract build. The generated invocation
builders also validate stored recovery intent against the signed body. Native
event scans use opaque cursors and the SDK's fixed-range history walker. Queued
processing reads require a snapshot at or above the enqueue receipt height;
only stale reads are retried.
