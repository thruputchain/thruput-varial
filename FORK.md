# Fork notes

This repository is a fork of
[stellar/freighter](https://github.com/stellar/freighter) (Varial). It adds
Thruput mode. With Thruput mode off, the wallet must work exactly like Varial.

Keep the fork small. Put Thruput code in Thruput folders. Change an upstream
file only to connect Thruput code, and add the change to the table below.

## Thruput folders

| Folder                                   | Contents                                               |
| ---------------------------------------- | ------------------------------------------------------ |
| `extension/src/thruput/`                 | Code shared by the popup, background and inpage script |
| `extension/src/background/thruput/`      | Background service: keys, approvals, RPC, storage      |
| `extension/src/popup/views/Thruput/`     | Thruput screens and the Thruput mode controls          |
| `extension/public/thruputInpage.ts`      | Thruput wallet provider for web pages                  |
| `extension/webpack/thruput-*.js`         | Build-time manifest and configuration changes          |
| `extension/public/static/thruput-icons/` | Varial icons with a "T" badge                          |
| `extension/specs/THRUPUT.md`             | Design, rules and threat model                         |

## Upstream files that we change

| File                                                                                                                               | Change                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/`                                                                                                                         | Our CI, release and Futurenet workflows; the upstream workflows are deleted. Our `README.md`, `CONTRIBUTING.md`, `SECURITY.md` and issue templates are new files that GitHub shows in place of the root ones. The PR template links to them. |
| `AGENTS.md`, `extension/.env.example`                                                                                              | A Thruput section at the end                                                                                                                                                                                                                 |
| `@shared/api/types/types.ts`                                                                                                       | `Account.importSource` for imported Thruput keys                                                                                                                                                                                             |
| `@shared/constants/services.ts`                                                                                                    | Thruput message types                                                                                                                                                                                                                        |
| `jest.config.js`, `extension/tsconfig.json`                                                                                        | Thruput SDK support                                                                                                                                                                                                                          |
| `package.json`, `extension/package.json`, `yarn.lock`                                                                              | Thruput SDK and the live test script                                                                                                                                                                                                         |
| `.yarnrc.yml`                                                                                                                      | `@thruputchain/*` skips the npm age gate, as `@stellar/stellar-sdk` does upstream                                                                                                                                                            |
| `extension/public/background.ts`, `extension/public/contentScript.ts`                                                              | Start the Thruput service and message relay                                                                                                                                                                                                  |
| `extension/src/background/index.ts`                                                                                                | Send Thruput messages to the Thruput service                                                                                                                                                                                                 |
| `extension/src/background/messageListener/handlers/importAccount.ts`, `helpers/store-account.ts`, `helpers/get-stored-accounts.ts` | Keep `importSource` for imported Thruput keys                                                                                                                                                                                                |
| `extension/webpack.common.js`                                                                                                      | Inpage entry, Thruput defines, manifest transform                                                                                                                                                                                            |
| `extension/webpack.extension.js`                                                                                                   | Run the Sentry plugin only with a Sentry token                                                                                                                                                                                               |
| `extension/src/popup/App.tsx`                                                                                                      | Register the `thruput` Redux slice                                                                                                                                                                                                           |
| `extension/src/popup/Router.tsx`                                                                                                   | Thruput routes, the mode-aware index route, the Thruput tab bar in Thruput mode                                                                                                                                                              |
| `extension/src/popup/views/Settings/index.tsx`                                                                                     | The Thruput mode row                                                                                                                                                                                                                         |
| `extension/src/popup/constants/routes.ts`, `extension/src/popup/metrics/views.ts`                                                  | The Thruput routes and their screen names                                                                                                                                                                                                    |
| `extension/src/popup/locales/`                                                                                                     | Thruput strings. These are generated; see below.                                                                                                                                                                                             |

These files are ours, but they sit in upstream folders:
`popup/ducks/thruput.ts`, `popup/helpers/thruput.ts`, `popup/views/Home/`,
`contentScript/helpers/redirectThruputMessages.ts`, and the scripts in
`scripts/`.

Thruput screens reuse Varial components (`AccountChip`, `SlideupModal`,
`SheetLayout`, `SubviewHeader`, `InlineAddButton`, `Shimmer`) and Varial styles
(`AccountHeader`, `BalanceRow`, `TabBar`). They do not change them.

Do not edit `extension/public/static/manifest/v3.json`. The build applies the
Thruput changes with `extension/webpack/thruput-manifest.js`.

## Sync with upstream

This fork follows Varial **releases**, not `master`. Upstream `master` can need
backend changes that Varial has not deployed yet. For example, swap quotes on
`master` use a backend endpoint that the production backend does not serve.

Run the sync script on a new branch:

```bash
git checkout -b chore/sync-varial
scripts/sync-upstream.sh
```

It merges the latest release tag, such as `5.53.1` (it never rebases). To merge
another ref, pass it as the first argument. It removes every upstream workflow
and action (also new ones), adds this fork's translation keys to upstream's
files, regenerates the translations and commits with `--no-verify`. It stops if
other conflicts need a person.

Then run `yarn test:ci`, `yarn build:extension` and `yarn test:e2e`, and open a
pull request.

Merge a sync pull request with **Create a merge commit**. Do not squash or
rebase it. Only a merge commit records that `main` contains upstream's commits.
Without it, the next sync compares from the old merge base, and every conflict
that was already resolved comes back. Squash all other pull requests.

Notes:

- Commit 5111dbaa reset upstream files from `master` (af2e275b) to the 5.53.1
  release. Git still counts those `master` commits as merged. The commit has an
  `Upstream-Reverted: af2e275b` trailer, so the script reverts it before it
  merges the first release that contains af2e275b. Use the same trailer if you
  ever have to remove unreleased upstream changes again.

- Commit a merge with `--no-verify`. The pre-commit hook runs Prettier on all
  staged files, and it would reformat upstream files.
- The translation parser cannot see Thruput error messages that are translated
  at run time. Do not depend on it to restore translation keys.
- When upstream changes its icons, run `scripts/generate-thruput-icons.sh`.

The build and the pre-commit hook need `INDEXER_URL` and `INDEXER_V2_URL`. To
build without a backend, set both to `http://indexer.invalid`. Thruput mode does
not use the backend.
