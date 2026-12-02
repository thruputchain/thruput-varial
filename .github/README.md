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

- **Thruput mode off:** the wallet works like Varial on Stellar Testnet and
  Futurenet. For Stellar Mainnet, use [Varial](https://varialwallet.com/).
- **Thruput mode on:** the wallet shows your accounts on Thruput, with the same
  keys. Send and receive Thruput tokens, track tokens, see activity, and connect
  to Thruput apps.

This repository is a fork of
[stellar/freighter](https://github.com/stellar/freighter), the source of Varial.
We merge each Varial release.

> **Preview software.** Thruput Varial is for test networks only: Stellar
> Testnet and Futurenet, and Thruput Futurenet, which can reset. Use a new
> recovery phrase, not one that holds real funds. It is for Chrome only.

## Install

1. Download the newest `thruput-varial-*-chrome.zip` from
   [Releases](https://github.com/thruputchain/thruput-varial/releases), and
   extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.
4. Create or import a wallet.
5. Go to **Settings → General** and turn on **Thruput mode**.
6. On the home screen, click **Fund account** to get test tokens. Later, get
   more from the Faucet in **Discover**.

If the store version of Varial is also installed, both wallets answer Stellar
apps. Turn off one of them in `chrome://extensions` to choose which one answers.

## Use Thruput mode

| Screen           | What it does                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Home             | Your Thruput balance and tokens. Receive and Send. Swap is coming soon.                         |
| Activity         | Transactions you sent, their status, and recent incoming transfers.                             |
| Discover         | The Thruput faucet, and example apps: swap, launchpad, voting, airdrop and counter.             |
| Wallets sheet    | Change account. The gear opens Thruput settings.                                                |
| Thruput settings | Network (also custom networks, such as a local node), connected apps, prototype account import. |

Thruput apps find the wallet through the
[Thruput wallet provider](https://docs.thruput.network/tools/wallet-provider/).
To build one, start with the
[TypeScript integration guide](https://docs.thruput.network/tools/wallet-integration/).

## License

[Apache-2.0](../LICENSE), the same license as Varial. Thruput Varial is based on
[Varial](https://github.com/stellar/freighter) by the Stellar Development
Foundation.
