#!/bin/sh
# Extracts the UI folder of alantoewsio/skills, with its history, into a branch
# of this repo. The same commit always gives the same commits here, so a branch
# that was still open when the UI moved can be extracted later and merged.
#
#   scripts/extract-from-skills.sh <skills repo> <commit or branch> <new branch here>
#
# It works in a temporary bare clone. Neither the skills repo nor any branch
# here but the new one is changed.
set -eu
source_repo=$(cd "$1" && pwd)
commit=$(git -C "$source_repo" rev-parse --verify "$2^{commit}")
branch=$3
here=$(git rev-parse --show-toplevel)
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT

git init --quiet --bare "$temp/clone"
cd "$temp/clone"
git fetch --quiet --no-tags "$source_repo" "$commit:refs/heads/extracted" 2>/dev/null ||
  git fetch --quiet --no-tags "$source_repo" "$2:refs/heads/extracted"
test "$(git rev-parse extracted)" = "$commit"
# After --subdirectory-filter the paths in the index have lost their ui/.
FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -d "$temp/work" --prune-empty \
  --subdirectory-filter ui \
  --index-filter 'git rm -r --cached --quiet --ignore-unmatch prototype-dev-skills-ui' \
  -- extracted
git -C "$here" fetch --quiet --no-tags "$temp/clone" "extracted:refs/heads/$branch"
echo "$commit is $(git -C "$here" rev-parse "$branch") on $branch"
