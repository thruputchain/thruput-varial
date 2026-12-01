# Thruput mode

Thruput Varial is Varial with one addition: **Thruput mode**. With Thruput mode
off, the wallet works exactly like Varial on Stellar. With it on, the wallet
shows the user's accounts on the [Thruput](https://www.thruput.network/)
network, and web apps can connect to it through the Thruput wallet provider.

This document describes the design, the rules that the code must keep, and the
threat model. [FORK.md](../../FORK.md) lists where the code is and how to merge
upstream.

## Design

### One wallet, two chains

Thruput uses the wallet's existing software keys. There is no second vault,
recovery phrase or password.

- Each Ed25519 key has a Stellar address (`G…`) and a Thruput address. The
  Thruput address is the pubkey account for the same key, with account nonce
  zero.
- The wallet shows Thruput addresses as checksummed Z StrKeys (`Z…`). The
  provider wire uses base58, as the Thruput provider contract requires.
- Hardware wallets stay Stellar only.
- Thruput has its own network selection, connected sites, approvals, tokens and
  transaction records, in `thruputWallet.v2` in `browser.storage.local`.
  Stellar settings are not shared.

### Thruput mode

The mode is a saved setting (`thruputMode`). A new install opens on Stellar.
Settings → General → **Thruput mode** turns it on. In Thruput mode the home
screen, the tab bar and the account sheet show Thruput. The **Thruput** pill in
the header returns to Stellar.

The mode controls only the screens. The Thruput provider is always available to
web apps: a connect or sign request opens a Thruput approval window in either
mode.

### Networks

| Network           | RPC                                                   | Builds           |
| ----------------- | ----------------------------------------------------- | ---------------- |
| Thruput Futurenet | `https://rpc.thruput.network`                         | All              |
| Thruput Localnet  | `THRUPUT_LOCAL_RPC_URL`, else `http://127.0.0.1:9545` | Development only |
| Custom networks   | Added by the user                                     | All              |

The wallet pins each network's identity (its network hash). Every RPC client
must prove the pinned hash before use. Futurenet and local nodes can reset.
When the hash no longer matches, the home screen asks the user to confirm the
new network. Only then does the wallet save the new hash. Approvals and
connections for the old identity end. The user can switch to Futurenet or a
custom network that has reset: the wallet selects it with the old hash, and
every request fails until the user confirms the reset.

**Custom networks.** Thruput settings → Network → **Custom network…** adds a
network, for example a local node (**Use a local node** fills in
`http://127.0.0.1:9545`):

1. The user enters a name and an RPC URL. Remote RPCs must use HTTPS. Plain
   HTTP is accepted only for `localhost` and `127.0.0.1`.
2. Chrome asks for access to that host. The manifest lists custom RPC hosts as
   `optional_host_permissions`, so a build has no access to them until the user
   allows it.
3. The wallet reads the network hash and shows it. The user confirms it.
4. The wallet reads the hash again, and saves and selects the network only if
   it did not change.

A user can save up to 16 custom networks, and remove them in Thruput settings.
If the selected network is removed, the wallet selects Futurenet. A network
that has an unresolved transfer cannot be removed, because only its RPC can
resolve the transfer.

### Tokens

The wallet tracks the native token (HOG, shown as **Thruput tokens**) and the
tokens that the user adds by contract address, on each network. Thruput has no
API that lists the tokens an account holds, so the wallet does not discover
tokens. It shows every tracked token, also with a zero balance.

### Code

| Layer           | Where                                                            | Job                                          |
| --------------- | ---------------------------------------------------------------- | -------------------------------------------- |
| Inpage provider | `extension/public/thruputInpage.ts`                              | The `WalletProvider` that web pages discover |
| Content script  | `extension/src/contentScript/helpers/redirectThruputMessages.ts` | Checks page messages and relays them         |
| Background      | `extension/src/background/thruput/`                              | Keys, sessions, approvals, submission, RPC   |
| Popup           | `extension/src/popup/views/Thruput/`, `popup/ducks/thruput.ts`   | Thruput screens and state                    |
| Shared          | `extension/src/thruput/`                                         | Types, networks, transaction inspection      |

Popup actions use one message type with a typed action map
(`ThruputUiRequests`). The background checks every input again at run time.

## Rules the code must keep

1. **Keys stay in the background.** The popup and web pages never get private
   keys. Every signature happens in the background, after the user approves.
2. **Key reuse needs separate messages.** Stellar signs only 32-byte hashes.
   Thruput signs a domain-separated preimage that is longer than 32 bytes. So a
   signature for one chain is never valid on the other.
   `__tests__/keyReuse.test.ts` fails if a new signing call appears.
3. **Never learn a network identity silently.** Clients prove the pinned hash.
   A new hash needs the user's confirmation.
4. **Signing does not broadcast.** Each approved signature can be submitted
   once, by the origin that requested it.
5. **Save before broadcast.** The signed bytes are saved before the wallet sends
   them. Admission does not prove commitment. Commitment does not prove
   success. The wallet keeps the evidence, and the user can check the original
   transaction later.
6. **Never repeat an unclear request.** A funding request saves its nonce
   first. If its outcome is not known, the wallet observes it but does not send
   it again.
7. **A session change stops old work.** Locking, unlocking, an account change or
   a network change starts a new epoch. Pending approvals end, and work from
   the old epoch cannot have effect.

## Threat model

| Threat                                                   | Control                                                                                                                                                                                                                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A web page sends forged or oversized requests            | The content script accepts only same-window, same-origin messages with a valid ID and a valid provider request, and at most 16 at a time. The background checks them again.                                                                                       |
| A frame or an opaque origin asks for access              | Only top-level `http(s)` documents can use the provider.                                                                                                                                                                                                          |
| A page navigates away while an approval is open          | Approvals belong to one document ID. The wallet checks that the same document is still live before it signs and before it submits.                                                                                                                                |
| A page reuses a signature, or another site submits it    | An approval is scoped to (origin, account, network) and works once.                                                                                                                                                                                               |
| Another extension page or a web page sends popup actions | Only the wallet's `index.html` (and the development server in development builds) can send them.                                                                                                                                                                  |
| The RPC changes network identity                         | Clients prove the pinned hash. The user confirms a reset.                                                                                                                                                                                                         |
| A malicious contract hides what a call does              | The approval screen decodes `DefaultWallet.execute` and ERC20 `transfer`, and marks other calls as not decoded. The wallet refuses an `execute` that mints or forwards auth tokens, because the screen cannot show them. Simulation is optional and is not proof. |
| The service worker restarts during a request             | Session permissions are kept in session storage with a marker for the unlock session. Signed but unsubmitted approvals are dropped. Outgoing records survive.                                                                                                     |

Out of scope: a compromised browser or operating system, and a user who
approves a transaction that they did not read.

## Develop

Requirements: Node 22 and Yarn through Corepack.

```sh
corepack enable
yarn install --immutable
yarn build:freighter-api
INDEXER_URL=http://indexer.invalid INDEXER_V2_URL=http://indexer.invalid \
  yarn build:extension
```

Load `extension/build` at `chrome://extensions` with **Load unpacked**. Thruput
mode does not need a Stellar backend. The placeholder URLs above turn off the
Stellar features that need one.

### Local node

Install the `thruput` CLI from
[thruputchain/thruput-tools](https://github.com/thruputchain/thruput-tools)
and start a node:

```sh
thruput node
```

In any build, add it as a custom network: Thruput settings → Network →
**Custom network…** → **Use a local node**. Development builds also have a
built-in Localnet; to use another port for it, build with
`THRUPUT_LOCAL_RPC_URL=http://127.0.0.1:<port>`.

### Tests

```sh
yarn test:ci                       # unit tests
yarn test:e2e                      # Stellar browser tests
yarn test:e2e:thruput              # Thruput browser test on a new local node
yarn test:e2e:thruput --futurenet  # live Futurenet test
```

The Thruput test creates a new browser profile and a test wallet, and uses test
tokens. It covers funding, Send, Receive, the provider (connect, sign, submit),
single-use approvals, worker restart and history.

- **New local node** (the default): set `THRUPUT_CLI` to the absolute path of
  the `thruput` CLI. The test starts a node on port 9545. To use another port,
  set `THRUPUT_LOCAL_RPC_PORT`, and build with the same port in
  `THRUPUT_LOCAL_RPC_URL`. Set `THRUPUT_DEVNODE_BINARY` to use the devnode from
  `thruput toolchain which`.
- **`--existing-localnet`**: test against a local node that is already
  running.
- **`--futurenet`**: test against Futurenet.

CI runs the local test on each pull request. The Futurenet test runs weekly,
because Futurenet can reset.
