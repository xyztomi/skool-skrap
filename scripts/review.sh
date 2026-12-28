#!/bin/sh
set -eu

fail() {
  echo "$1" >&2
  exit 1
}

usage='Use npm run review [-- PR_NUMBER] or npm run review -- --brief [ISSUE_NUMBER] or npm run review -- --all or npm run review -- --record <finding|verification|live> [ISSUE_NUMBER|--all]'
brief=false
record=''
if [ "${1-}" = '--record' ]; then
  case "${2-}" in
    finding|verification|live) record=$2 ;;
    *) fail "$usage" ;;
  esac
  shift 2
elif [ "${1-}" = '--brief' ]; then
  brief=true
  shift
fi
[ "$#" -le 1 ] || fail "$usage"
if [ "$#" -eq 1 ]; then
  case "$1" in
    --all) [ "$brief" = false ] || fail "$usage" ;;
    ''|*[!0-9]*) fail "$usage" ;;
  esac
fi
changes=$(git status --porcelain)
[ -z "$changes" ] || fail 'Commit or set aside local changes before reviewing.'
if [ -n "$record" ]; then
  exec node scripts/review-brief.js --record "$record" "$@"
fi
if [ "${1-}" = '--all' ]; then
  head=$(git rev-parse HEAD)
  node scripts/review-brief.js --all "$head"
  echo "Review snapshot: $head"
  exit 0
fi
git fetch origin main
base=$(git rev-parse origin/main)
head=$(git rev-parse HEAD)
range="$base...$head"
git merge-base --is-ancestor "$base" "$head" || fail 'Integrate origin/main before reviewing.'
if git diff --quiet "$range"; then
  fail 'No changes to review against origin/main.'
fi
git diff --check "$range"

if [ "$brief" = true ]; then
  node scripts/review-brief.js "$base" "$head" "$@"
elif [ "$#" -eq 1 ]; then
  pr=$(gh api "repos/xyztomi/skool-skrap/pulls/$1")
  printf '%s\n' "$pr" | node scripts/check-review.js "$range"
  echo "PR #$1 matches the local review range."
else
  git log "$base..$head" --oneline
  git diff --stat "$range"
  echo "Inspect the full patch with git diff $range"
fi
echo "Reviewed range: $range"
