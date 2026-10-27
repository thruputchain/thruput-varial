# Stellar + Thruput wallet

Tracking: GH-484 and GH-511. Qualification targets: Chrome, Futurenet and localnet.

## Native API baseline

Use client **0.24.0**, protocol **0.19.0**, CLI **0.40.0** and
hog-devnode **0.1.31-rc.16** (RPC wire **14.1.1**) for the current baseline.
The client provides the `thruput_erc20_if` event binding used by this runtime.
The old `groundhog_erc20_if` transfer signature misses incoming native transfers.
New wallets default to **Thruput Futurenet**, formerly Devnet. Existing Localnet
selections are preserved. Both networks are available in settings.

Futurenet uses `https://rpc.thruput.network` and network hash
`DFizVugYrvktaiKivvCx2P1ApArLuyYmH6vN3HN7FcNT`, verified against the live RPC
after the network reset.
Network selection verifies the configured hash before saving it. A different
RPC identity fails the request without changing the selected network.

Version-2 storage migrates the old `devnet` selection and the previous Futurenet
hash (`6RgqYi69r94rCG1qKZ5NfCMAxonNAMXbDsFZMgGwgP2J`) to `futurenet` with the
current hash and clears signing approvals. The changed session marker requires
dApps to connect again. Historical outgoing records get the new network name,
but keep their original hashes, signed bytes, and recovery evidence. Assets,
account selections, and funding attempts remain scoped to their original hash.
An old-chain transaction cannot be observed through the new chain's RPC.

Addresses, public keys, network/transaction/contract hashes and decoded swap
request IDs use case-sensitive, unprefixed base58. Transaction XDR, calldata,
entrypoints, raw event bytes and storage keys retain hex. Pagination cursors are
opaque strings; `nextCursor: null` ends a scan.
Seed import remains the explicit `thruput-seed-v1` hex format.

Start with a fresh test profile and current swap deployments. Pre-launch API
shapes and recovery records are not migrated. The Thruput storage namespace is
`thruputWallet.v2`, schema 2; its records must match the current types.

## Integration decisions

The first integration exposes Thruput pubkey accounts controlled by the existing
Freighter software keys. It does not replace the vault, change Stellar
derivation, or reinterpret existing Stellar addresses. Each key has a Stellar
public address and a separately derived Thruput address with account nonce zero.
Hardware accounts remain Stellar-only until their signing protocol is qualified.

The existing account-creation, backup, restore, and import flows continue to own
key material. The Thruput service uses a background-only SDK signer. Neither the
popup nor the page receives private keys. Stellar transaction parsers must never
receive Thruput XDR, even though both protocols use XDR and Ed25519.

Thruput has separate network configuration, permissions, transaction approvals,
assets, and recovery records. Network identity is the protocol network hash,
not a URL or display name. Stellar settings and service calls remain separate.

The provider has its own discovery identity and obeys provider contract 2.0.0.
Signing does not broadcast. Submission consumes the exact approved bytes once,
including ambiguous failures. Losing permission never deletes recovery history.
Transaction outcomes remain associated with their original network and account.
Persist signed bytes before broadcast. Admission does not prove commitment, and
commitment does not prove successful execution. Preserve unfamiliar execution
results and known commitment heights for later observation. Funding stores its
nonce before its single faucet call and resumes through read-only observation
when a transaction hash is available. An ambiguous request without a hash is
retained and is not repeated.

## Recovery compatibility

The prototype uses `m/44'/1'/index'`; Freighter uses Stellar derivation. Restoring
a prototype phrase through the ordinary Stellar recovery flow therefore does
not recover the prototype's keys. Use **Import a Thruput prototype account** on
the Thruput screen after creating or unlocking the main wallet. It supports the
prototype phrase plus an explicit zero-based index, or an imported 32-byte seed.
The import records its source/path in encrypted key metadata, reauthenticates
with the wallet password, and preserves the main wallet's recovery phrase.

Keep the prototype's original phrase or imported-key backup: the main wallet's
phrase does not recover these imported accounts. A golden vector from the
prototype and the real-browser import/backup-preservation check cover this path.

A new fork installation cannot read official Freighter's browser storage. A
release must explain its supported restore/import path. Never copy or mutate
another extension's vault.

## Baseline and verification

On 25 October 2026, Chrome acceptance passed on hosted Futurenet (tools 0.40.0,
runtime rc.16, wire 14.1.1) and an isolated local rc.16 node with CLI 0.40.0.
Both runs checked funding, a one-token Send transfer, recipient balance and
incoming event, dApp signatures, submission, indexed history, authorized
simulation, and recovery after worker termination and popup closure.
The full unit suite passed: 247 suites, 2,053 tests; 51 tests were skipped.
Development and translation builds passed. Firefox and live Stellar backend
flows were not qualified in this run.

Hosted evidence:

- Send: `2dcj8SF8s4dewmDKwzCYMqvSd4z4om2obeZKgf1a3sBK`
- Provider submission: `GEj8SsdpLLEKpDLRzU2kFBWNrqGYkwCo5sQxb4VVp8LR`

[Futurenet home screenshot](images/thruput-futurenet.png) from the disposable
acceptance wallet.

A new recipient funds its balance-row storage from the received native tokens.
The acceptance check verifies the nominal transfer amount through its event
and checks that the recipient's free balance increases. A one-base-unit transfer
to an empty recipient did not commit during qualification (executor retry code
3). RPC connection timeouts also occurred in earlier runs; the successful
hosted run used Node's `--dns-result-order=ipv4first` on this machine.

On 21 October 2026, Chrome acceptance passed with CLI 0.33.0 and runtime rc.11
on isolated local nodes: funding, signing, submission, receipt recovery,
authorized simulation, Counter deployment, atomic execution and rollback.
The current examples Swap app and Freighter's native swap flow also passed,
including lock and service-worker termination after enqueue, followed by explicit
processing of the original request. Unit checks passed: 247 suites, 2,040 tests.
Firefox and live Stellar backend flows were not qualified in this run.

Upstream baseline: `a701189d930bee1c75ba2c50059e158197ae17c3` (`master`). Local
`main` starts at that revision; implementation branch is
`feature/gh-484-thruput-wallet`. The Stellar remote is fetch-only.

Current dependency qualification uses client 0.24.0 and protocol 0.19.0. The
GitHub Packages scope requires a read-packages token supplied through
`THRUPUT_NPM_TOKEN`; credentials must not enter tracked files.

Build the public Stellar SDK before the full Jest suite, as the Node compatibility
test imports its compiled package. Use Corepack when the local Yarn shim is not
configured:

```sh
corepack yarn install --immutable
corepack yarn build:freighter-api
corepack yarn test:ci --runInBand
corepack yarn build:extension
```

Provide the ordinary Freighter backend environment variables for builds and
Stellar testing. Synthetic localhost endpoints are sufficient for a compile
check, but are not evidence that Stellar network flows work.

## Manual testing

Load `extension/build` with **Load unpacked** at `chrome://extensions`, with
Developer mode enabled. After each build, reload the extension and reopen its
popup.

Thruput is the default home screen. The visible chain selector opens the Stellar
home when needed. The two homes share the account summary and action-tile
components. On Thruput, the main balance is a native-token quantity without a
ticker suffix, not a fiat total. The asset is labeled **Thruput tokens**.
Swap is disabled. **Request test tokens** is on the home screen above **Add token**.
It uses the native faucet on the selected network. **Add** opens Receive;
**Add token** opens only the custom-token form.
**Send** opens the Thruput transfer form; **History** opens activity and recovery.
The options dropdown provides **Copy address**, **Account details** (Receive),
**Settings**, locking, supported sidebar mode, fullscreen mode, and feedback.
The network label opens settings, including network selection and prototype
import. The Stellar home still requires working Freighter backend URLs.

The receive QR encodes only the Thruput address. It does not encode a network or
amount; the sender must select the same network shown in the receive view.
Stellar addresses are not shown in the Thruput receive view or settings.

Start a compatible local RPC before selecting Localnet. On the development
machine, the tested ordinary-node command is:

```sh
thruput node --hog-devnode-version 0.1.31-rc.16
```

The wallet requires wire `>=14.0.0 <15.0.0` and native named requests.
Discovery checks the endpoint's wire version, supported methods and network.

Use the same published runtime for funding, signing, submission and authorized
simulation. Earlier source-build qualification is historical and does not select
the runtime for this baseline.

## Qualification boundaries

The first end-to-end checkpoint is account selection, HOG balance, dApp connect,
review/sign, submit, and receipt recovery after closing the popup. Expand from
that checkpoint to tracked ERC20 assets, activity, and invocation simulation.

Invocation simulation does not prove admission, replay/expiry validity, attached
code availability, or eventual commitment. It must remain visibly separate from
decoding and committed receipts. Root-address history is not a complete incoming
transfer feed; tracked-token events are required for that coverage.

Production bridging, hardware signing, source-address provider accounts, prices,
and full swap/NFT parity are separate work. Publishing requires owner approval.

## Running the browser acceptance check

After building the extension, use a compatible CLI's absolute path:

```sh
THRUPUT_CLI=/absolute/path/to/thruput node scripts/test-thruput-extension.mjs
```

The harness owns an ephemeral local node, isolated CLI configuration, and fresh
Chromium profile. Port 9545 must be unused. It creates a disposable software
account, requests local test HOG, connects a page through the real provider,
approves and verifies a signature, submits, checks a committed receipt, rejects
repeat submission, and verifies recovery after reopening the wallet. It also
checks narrow/wide layout overflow and Portuguese rendering. No existing browser
profile or wallet is accessed. Set `CHROMIUM_PATH` to override `/usr/bin/chromium`.

For an isolated port, build with `THRUPUT_LOCAL_RPC_URL=http://127.0.0.1:19545`
and run the harness with `THRUPUT_LOCAL_RPC_PORT=19545`. Production builds use
the fixed local RPC URL. The swap fixture accepts the same port setting.

Pass `--existing-localnet` to reuse a running compatible node on port 9545.
This mode still creates a disposable browser wallet and requests test funds,
but does not start, stop, or reset the node.

Set `THRUPUT_QR_DECODER` to an absolute `zbarimg` path to decode a screenshot of
the rendered receive QR and compare it with the selected account address.

Set `WALLET_SCREENSHOT_DIR` to capture the public account screen. The harness
does not capture seed phrases or populated password fields.

Invocation simulation qualification is a separate assertion:

```sh
REQUIRE_THRUPUT_SIMULATION=1 THRUPUT_CLI=/absolute/path/to/thruput \
  node scripts/test-thruput-extension.mjs
```

This requires an RPC and runtime that both preserve simulated authorization.
The wallet passes the transaction's verified pubkey claim (key hash and nonce)
as the native `assumedAuth` simulation field.
Use the published rc.16 runtime listed above. `THRUPUT_DEVNODE_BINARY` can select
an already downloaded copy of that runtime. Record the CLI, runtime and wire
versions with the results.

For hosted Futurenet, no local CLI or node is required:

```sh
REQUIRE_THRUPUT_SIMULATION=1 node scripts/test-thruput-extension.mjs --futurenet
```

This check creates a disposable wallet and uses public test funds. It verifies
the pinned network hash, the default network and enabled selector, funding,
Send, recipient balance, dApp signing and submission, simulation, indexed
history, and recovery after worker termination and popup closure. Swaps require
a separately qualified Futurenet contract deployment.

Failed runs retain their isolated browser profile and print its directory so
signed transaction evidence remains available. These profiles contain disposable
test-wallet data and must not be committed.
