#!/usr/bin/env bash
# Merges stellar/freighter (Varial) into the current branch. See FORK.md.
#
# The script resolves the conflicts that repeat on every sync:
# - Workflows that upstream changed and this fork deleted stay deleted.
# - Translation files: upstream's files, plus the keys that this fork added.
# It stops when other conflicts need a person. It does not push.
#
# Usage: scripts/sync-upstream.sh [upstream-ref]   (default: upstream/master)
set -euo pipefail

ref="${1:-upstream/master}"
root="$(git rev-parse --show-toplevel)"
cd "$root"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Commit or stash your changes first." >&2
  exit 1
fi
if ! git remote get-url upstream >/dev/null 2>&1; then
  git remote add upstream https://github.com/stellar/freighter.git
fi
git fetch upstream

base="$(git merge-base HEAD "$ref")"
echo "Merging $ref ($(git rev-parse --short "$ref")) into $(git branch --show-current)"
git merge --no-ff --no-commit "$ref" || true

# Workflows that this fork deleted stay deleted.
git diff --name-only --diff-filter=U -- .github/workflows | while read -r path; do
  if ! git cat-file -e "HEAD:$path" 2>/dev/null; then
    git rm -q -- "$path"
    echo "Kept deleted: $path"
  fi
done

# Translations: upstream's files plus the keys that this fork added.
for locale in en pt; do
  path="extension/src/popup/locales/$locale/translation.json"
  if git diff --name-only --diff-filter=U -- "$path" | grep -q .; then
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
  echo "  yarn build:extension:translations && git add extension/src/popup/locales"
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
