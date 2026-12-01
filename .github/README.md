# Thruput Varial

[![CI](https://github.com/thruputchain/thruput-varial/actions/workflows/ci.yml/badge.svg)](https://github.com/thruputchain/thruput-varial/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](../LICENSE)

[Website](https://www.thruput.network/) ·
[Developer docs](https://www.thruput.network/docs/) ·
[Community discussions](https://github.com/thruputchain/thruput-docs/discussions)
·
[Discord: #thruput](https://discord.com/channels/897514728459468821/1564948118162898954)
([join server](https://discord.gg/stellardev))

Thruput Varial is the [Varial](https://varialwallet.com/) wallet extension with
**Thruput mode**. Use one wallet for Stellar and for the
[Thruput](https://www.thruput.network/) network.

- **Thruput mode off:** the wallet works exactly like Varial on Stellar.
- **Thruput mode on:** the wallet shows your accounts on Thruput, with the same
  keys. Send and receive Thruput tokens, track tokens, see activity, and connect
  to Thruput apps.

This repository is a fork of
[stellar/freighter](https://github.com/stellar/freighter), the source of Varial.
Both are projects of the Stellar Development Foundation. We merge upstream
changes regularly. See [FORK.md](../FORK.md).

> **Preview software.** Thruput Varial runs on Thruput Futurenet, a test network
> that can reset. Use it with test funds only. It is for Chrome only.

## Install

1. Download the newest `thruput-varial-*-chrome.zip` from
   [Releases](https://github.com/thruputchain/thruput-varial/releases), and
   extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.
4. Create or import a wallet.
5. Go to **Settings → General** and turn on **Thruput mode**.
6. On the home screen, click **Get test tokens**.

If the store version of Varial is also installed, both wallets answer Stellar
apps. Turn off one of them in `chrome://extensions` to choose which one answers.

## Use Thruput mode

| Screen           | What it does                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Home             | Your Thruput balance and tokens. Receive, Send and Get test tokens.                             |
| Activity         | Transactions you sent, their status, and recent incoming transfers.                             |
| Discover         | Example Thruput apps: swap, launchpad, voting, airdrop and counter.                             |
| Wallets sheet    | Change account. The gear opens Thruput settings.                                                |
| Thruput settings | Network (also custom networks, such as a local node), connected apps, prototype account import. |

Thruput apps find the wallet through the
[Thruput wallet provider](https://docs.thruput.network/tools/wallet-provider/).
To build one, start with the
[TypeScript integration guide](https://docs.thruput.network/tools/wallet-integration/).

## Develop

You need Node 22 and Yarn through Corepack.

```sh
corepack enable
yarn install --immutable
yarn build:freighter-api
INDEXER_URL=http://indexer.invalid INDEXER_V2_URL=http://indexer.invalid \
  yarn build:extension
```

Load `extension/build` with **Load unpacked**. After you change background or
content-script code, build again and reload the extension.

- **Popup with hot reload:** `yarn start`, then open `http://localhost:9000`.
- **Stellar backend:** Stellar balances, history, Blockaid scans and transaction
  submission need the Varial backend. Set `INDEXER_URL` and `INDEXER_V2_URL` in
  `extension/.env`. With the placeholder URLs above, those Stellar features are
  off. Thruput mode does not use the backend.
- **Local node:** add it in Thruput settings → Network → **Custom network…**.
  See [Thruput mode: Develop](../extension/specs/THRUPUT.md#develop).

### Tests

```sh
yarn test:ci                       # unit tests
yarn test:e2e                      # Stellar browser tests
yarn test:e2e:thruput              # Thruput browser test on a new local node
yarn test:e2e:thruput --futurenet  # live Futurenet test
```

For the local test, set `THRUPUT_CLI` to the absolute path of the `thruput` CLI.
See [Thruput mode: Tests](../extension/specs/THRUPUT.md#tests).

## Data and privacy

Thruput Varial sends no analytics and no error reports. Amplitude and Sentry run
only when a build supplies their keys, and our builds do not.

The wallet talks to these services:

- **Thruput:** the Futurenet RPC (`rpc.thruput.network`). Explorer links open
  `explorer.thruput.network`.
- **Stellar:** the Varial backend set at build time, and the Stellar services
  that Varial uses.

## Documentation

- [Thruput mode: design, rules and threat model](../extension/specs/THRUPUT.md)
- [FORK.md: upstream files we change, and how to sync](../FORK.md)
- [Varial extension guide](../extension/README.md)
- [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md)

## License

[Apache-2.0](../LICENSE). Copyright Stellar Development Foundation.
