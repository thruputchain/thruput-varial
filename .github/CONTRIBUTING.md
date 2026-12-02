# Contributing

Thank you for your interest in Thruput Varial.

## Before you start

- This repository is a fork of Varial. Keep Thruput code in the Thruput folders,
  and change an upstream file only to connect Thruput code to it.
  [AGENTS.md](../AGENTS.md#thruput-varial-this-fork) lists the folders and the
  rules.
- A fix for Varial code that this fork did not change belongs upstream, in
  [stellar/freighter](https://github.com/stellar/freighter). We get it when we
  merge upstream.
- For a large change, open an issue first.

## Pull requests

1. Branch from `main`. Name the branch `type/description`, for example
   `fix/thruput-send-amount`.
2. Keep the pull request to one change. Do not mix refactoring with features.
3. Add or update tests.
4. Run the checks:

   ```sh
   yarn test:ci
   INDEXER_URL=http://indexer.invalid INDEXER_V2_URL=http://indexer.invalid \
     yarn build:extension
   ```

5. For a UI change, add screenshots in light and dark mode.
6. Put all text that users see through `t()`. The pre-commit hook updates the
   translation files. Add the Portuguese text for new keys.
7. Maintainers squash pull requests when they merge them. Upstream sync pull
   requests are the exception: merge them with a merge commit.

## Security-sensitive code

Read the Thruput rules in [AGENTS.md](../AGENTS.md#thruput-varial-this-fork)
before you change:

- `extension/src/background/thruput/` (keys, approvals, submission)
- `extension/src/contentScript/` and `extension/public/thruputInpage.ts`
  (messages from web pages)
- the manifest and `extension/webpack/thruput-manifest.js`

## Code of conduct

This project follows the [Stellar Code of Conduct](../CODE_OF_CONDUCT.MD).
