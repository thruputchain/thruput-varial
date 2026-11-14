# Fork notes

This repository is a fork of
[stellar/freighter](https://github.com/stellar/freighter) (Varial). It adds
Thruput mode. With Thruput mode off, the wallet must work exactly like Varial.

Keep the fork small. Put Thruput code in Thruput folders. Change an upstream
file only to connect Thruput code, and add the change to the table below.

## Thruput folders

| Folder                               | Contents                                               |
| ------------------------------------ | ------------------------------------------------------ |
| `extension/src/thruput/`             | Code shared by the popup, background and inpage script |
| `extension/src/background/thruput/`  | Background service: keys, approvals, RPC, storage      |
| `extension/src/popup/views/Thruput/` | Thruput screens and the Thruput mode controls          |
| `extension/public/thruputInpage.ts`  | Thruput wallet provider for web pages                  |
| `extension/webpack/thruput-*.js`     | Build-time manifest and configuration changes          |
| `extension/specs/THRUPUT_*.md`       | Design notes                                           |

## Upstream files that we change

| File                                                                                                                               | Change                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `.github/`                                                                                                                         | Our own CI and release workflows. We delete the upstream workflows.             |
| `@shared/api/types/types.ts`                                                                                                       | `Account.importSource` for imported Thruput keys                                |
| `@shared/constants/services.ts`                                                                                                    | Thruput message types                                                           |
| `eslint.config.js`, `jest.config.js`, `extension/tsconfig.json`                                                                    | Thruput SDK and generated code support                                          |
| `package.json`, `extension/package.json`, `yarn.lock`                                                                              | Thruput SDK and test scripts                                                    |
| `extension/public/background.ts`, `extension/public/contentScript.ts`                                                              | Start the Thruput service and message relay                                     |
| `extension/src/background/index.ts`                                                                                                | Send Thruput messages to the Thruput service                                    |
| `extension/src/background/messageListener/handlers/importAccount.ts`, `helpers/store-account.ts`, `helpers/get-stored-accounts.ts` | Keep `importSource` for imported Thruput keys                                   |
| `extension/webpack.common.js`                                                                                                      | Inpage entry, Thruput defines, manifest transform                               |
| `extension/src/popup/App.tsx`                                                                                                      | Register the `thruput` Redux slice                                              |
| `extension/src/popup/Router.tsx`                                                                                                   | Thruput routes, the mode-aware index route, the Thruput tab bar in Thruput mode |
| `extension/src/popup/views/Settings/index.tsx`                                                                                     | The Thruput mode row                                                            |
| `extension/src/popup/constants/routes.ts`, `extension/src/popup/metrics/views.ts`                                                  | The Thruput routes and their screen names                                       |
| `extension/src/popup/locales/`                                                                                                     | Thruput strings. These are generated; see below.                                |

These files are ours, but they sit in upstream folders:
`popup/ducks/thruput.ts`, `popup/helpers/thruput.ts`, `popup/views/Home/`.

Thruput screens reuse Varial components (`AccountChip`, `SlideupModal`,
`SheetLayout`, `SubviewHeader`, `InlineAddButton`, `Shimmer`) and Varial styles
(`AccountHeader`, `BalanceRow`, `TabBar`). They do not change them.

Do not edit `extension/public/static/manifest/v3.json`. The build applies the
Thruput changes with `extension/webpack/thruput-manifest.js`.

## Sync with upstream

1. Fetch and merge. Do not rebase `main`.

   ```bash
   git fetch upstream
   git merge --no-ff --no-commit upstream/master
   ```

2. Resolve the conflicts:
   - **Deleted workflows:** a modify/delete conflict on a workflow that we
     deleted: run `git rm` on it.
   - **Locales:** take upstream's files. Then add back the keys that we added
     since the last merge, and run `yarn build:extension:translations`. The
     parser cannot see Thruput error messages that are translated at run time,
     so do not depend on it to restore them.
3. Run `yarn test:ci`, `yarn build:extension` and `yarn test:e2e`.
4. Commit the merge with `git commit --no-verify`. The pre-commit hook runs
   Prettier on all staged files, and it would reformat upstream files.

The build and the pre-commit hook need `INDEXER_URL` and `INDEXER_V2_URL`. To
build without a backend, set both to `http://indexer.invalid`. Thruput mode does
not use the backend.
