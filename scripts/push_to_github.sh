#!/usr/bin/env bash
# Push the project to GitHub using credentials from .env WITHOUT printing them.
# Required in .env: GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPOSITORY
set -euo pipefail
cd "$(dirname "$0")/.."

# load .env without echoing anything
while IFS='=' read -r key value; do
  case "$key" in ''|\#*) continue;; esac
  value="${value%$'\r'}"
  export "$key=$value"
done < .env

: "${GITHUB_TOKEN:?GITHUB_TOKEN missing in .env}"
: "${GITHUB_OWNER:?GITHUB_OWNER missing in .env}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY missing in .env}"

REMOTE="https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_OWNER}/${GITHUB_REPOSITORY}.git"

git remote remove origin 2>/dev/null || true
git remote add origin "$REMOTE"
# create the repo if it does not exist yet (idempotent)
curl -sf -X POST "https://api.github.com/user/repos" \
  -H "Authorization:Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  -d "{\"name\":\"${GITHUB_REPOSITORY}\",\"private\":true}" 2>/dev/null \
  || echo "repo already exists or cannot be created (continuing)"

git push -u origin HEAD:main 2>&1 | sed 's/x-access-token:[^@]*@/x-access-token:***@/'
echo "PUSH OK -> https://github.com/${GITHUB_OWNER}/${GITHUB_REPOSITORY}"
