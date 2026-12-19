#!/usr/bin/env bash
set -euo pipefail

usage="usage: new-worktree.sh <branch-name> [base-ref]"
BRANCH="${1:?$usage}"
BASE_REF="${2:-${WT_BASE_REF:-}}"

MAIN_REPO="$(git worktree list --porcelain | head -1 | cut -d' ' -f2-)"
if [ -z "$BASE_REF" ]; then
  DEFAULT_BRANCH="$(git -C "$MAIN_REPO" symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null || echo origin/main)"
  BASE_REF="$DEFAULT_BRANCH"
fi
TREES_DIR="${WT_TREES_DIR:-$(dirname "$MAIN_REPO")/$(basename "$MAIN_REPO")-trees}"
TARGET="$TREES_DIR/${BRANCH//\//-}"

echo "==> main repo   $MAIN_REPO"
echo "==> worktree    $TARGET"
echo "==> branch      $BRANCH  (from $BASE_REF)"

git -C "$MAIN_REPO" fetch origin --prune
mkdir -p "$TREES_DIR"

if [ -d "$TARGET" ]; then
  echo "==> worktree already exists, re-provisioning"
elif git -C "$MAIN_REPO" show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git -C "$MAIN_REPO" worktree add "$TARGET" "$BRANCH"
else
  git -C "$MAIN_REPO" worktree add "$TARGET" -b "$BRANCH" "$BASE_REF"
fi

ENV_NOTE="none needed"
for f in .env .env.local; do
  if [ -f "$TARGET/$f" ]; then
    ENV_NOTE="$f already present"
  elif [ -f "$MAIN_REPO/$f" ]; then
    cp -f "$MAIN_REPO/$f" "$TARGET/$f"
    ENV_NOTE="$f copied from main clone"
  fi
done
if [ "$ENV_NOTE" = "none needed" ] && [ -f "$MAIN_REPO/.env.example" ]; then
  cp -f "$MAIN_REPO/.env.example" "$TARGET/.env"
  ENV_NOTE="SEEDED FROM .env.example - placeholder values, probably needs editing"
fi

INSTALL_NOTE="skipped (no lockfile)"
if [ -f "$TARGET/pnpm-lock.yaml" ]; then
  (cd "$TARGET" && pnpm install --frozen-lockfile) && INSTALL_NOTE="pnpm install ok" || INSTALL_NOTE="pnpm install FAILED"
elif [ -f "$TARGET/package-lock.json" ]; then
  (cd "$TARGET" && npm ci) && INSTALL_NOTE="npm ci ok" || INSTALL_NOTE="npm ci FAILED"
elif [ -f "$TARGET/uv.lock" ]; then
  (cd "$TARGET" && uv sync) && INSTALL_NOTE="uv sync ok" || INSTALL_NOTE="uv sync FAILED"
fi

PORT="${WT_PORT_START:-3100}"
while lsof -iTCP:"$PORT" -sTCP:LISTEN -t >/dev/null 2>&1; do
  PORT=$((PORT + 1))
done
printf 'export WT_PORT=%s\n' "$PORT" > "$TARGET/.worktree-env"

cat <<SUMMARY

--------------------------------------------------------------------
WORKTREE READY
  path      $TARGET
  branch    $BRANCH  (based on $BASE_REF)
  env       $ENV_NOTE
  deps      $INSTALL_NOTE
  free port $PORT  (source .worktree-env)
--------------------------------------------------------------------
SUMMARY
