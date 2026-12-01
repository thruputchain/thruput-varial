#!/usr/bin/env bash
# Merges a stellar/freighter (Varial) release into the current branch. See
# AGENTS.md. This fork follows releases, not master: master can need backend
# changes that Varial has not deployed yet.
#
# The script resolves the conflicts that repeat on every sync:
# - Upstream workflows and actions stay deleted, also new ones.
# - Translation files: upstream's files, plus the keys that this fork added.
# - A fork commit with an "Upstream-Reverted: <commit>" trailer removed
#   upstream changes that no release had yet. The script reverts it before it
#   merges a release that contains <commit>, so those changes come back.
# It stops when other conflicts need a person. It does not push.
#
# Usage: scripts/sync-upstream.sh [upstream-ref]   (default: latest release tag)
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
cd "$root"

branch="$(git branch --show-current)"
if [ -z "$branch" ] || [ "$branch" = main ]; then
  echo "Run this on a new branch, not on main. See AGENTS.md." >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Commit or stash your changes first." >&2
  exit 1
fi
if ! git remote get-url upstream >/dev/null 2>&1; then
  git remote add upstream https://github.com/stellar/freighter.git
fi
git fetch upstream --tags

# Release tags look like 5.53.1. Beta tags and this fork's v* tags do not match.
ref="${1:-$(git tag -l --sort=-v:refname | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | head -1)}"
if [ -z "$ref" ]; then
  echo "No upstream release tag found." >&2
  exit 1
fi

# Bring back upstream changes that a fork commit removed, once $ref has them.
git log --format='%H %(trailers:key=Upstream-Reverted,valueonly,separator=)' HEAD |
  while read -r commit reverted; do
    [ -n "$reverted" ] || continue
    git merge-base --is-ancestor "$reverted" "$ref" || continue
    git log --format=%B HEAD | grep -q "This reverts commit $commit" && continue
    echo "Reverting $(git rev-parse --short "$commit"): $ref contains $reverted"
    if ! git revert --no-edit "$commit"; then
      echo "Resolve the revert, run 'git revert --continue', then run this script again." >&2
      exit 1
    fi
  done

if git merge-base --is-ancestor "$ref" HEAD; then
  echo "Already up to date with $ref."
  exit 0
fi

base="$(git merge-base HEAD "$ref")"
echo "Merging $ref ($(git rev-parse --short "$ref")) into $branch"
# A merge with conflicts exits non-zero. The MERGE_HEAD check below finds a
# merge that did not start, for example when an untracked file is in the way.
git merge --no-ff --no-commit "$ref" || true
if ! git rev-parse -q --verify MERGE_HEAD >/dev/null; then
  echo "The merge did not start. Read the git output above." >&2
  exit 1
fi

# Upstream workflows and actions stay deleted. This also removes the ones that
# upstream added since the last sync, so they never run in this repository.
git ls-files -- .github/workflows .github/actions | sort -u | while read -r path; do
  if ! git cat-file -e "HEAD:$path" 2>/dev/null; then
    git rm -q -f -- "$path"
    echo "Kept deleted: $path"
  fi
done

# Translations: upstream's files plus the keys that this fork added.
for locale in en pt; do
  path="extension/src/popup/locales/$locale/translation.json"
  if [ -n "$(git diff --name-only --diff-filter=U -- "$path")" ]; then
    node - "$path" "$base" "$ref" <<'NODE'
const { execFileSync } = require("child_process");
const fs = require("fs");
const [path, base, ref] = process.argv.slice(2);
const read = (rev) =>
  JSON.parse(execFileSync("git", ["show", `${rev}:${path}`], { encoding: "utf8" }));
const ours = read("HEAD");
const original = read(base);
const merged = read(ref);
for (const [key, value] of Object.entries(ours))
  if (!(key in original) && !(key in merged)) merged[key] = value;
const sorted = Object.fromEntries(
  Object.entries(merged).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);
fs.writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
NODE
    git add -- "$path"
    echo "Merged translations: $path"
  fi
done

remaining="$(git diff --name-only --diff-filter=U)"
if [ -n "$remaining" ]; then
  echo
  echo "Resolve these conflicts by hand, then run this script's last steps:"
  echo "$remaining"
  echo
  echo "  INDEXER_URL=http://indexer.invalid INDEXER_V2_URL=http://indexer.invalid \\"
  echo "    yarn build:extension:translations && git add extension/src/popup/locales"
  echo "  git commit --no-verify"
  exit 2
fi

: "${INDEXER_URL:=http://indexer.invalid}"
: "${INDEXER_V2_URL:=http://indexer.invalid}"
export INDEXER_URL INDEXER_V2_URL
yarn install --immutable
yarn build:extension:translations
git add extension/src/popup/locales

# --no-verify: the pre-commit hook runs Prettier on staged upstream files.
git commit --no-verify -m "Merge $ref ($(git rev-parse --short "$ref"))"
echo
echo "Merged. Now run: yarn test:ci, yarn build:extension and yarn test:e2e."
