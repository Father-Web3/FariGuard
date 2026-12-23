#!/usr/bin/env bash
# Publishes one GitHub release for the commit being built.
#
#   publish-release.sh TAG TITLE NOTES LATEST FILE...
#
# LATEST is true or false. Needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA.
# Used by release.yml. It never replaces a release or moves a tag. "Not there"
# means GitHub answered 404; any other failure stops the release instead of
# counting as absent.
set -euo pipefail
tag=$1 title=$2 notes=$3 latest=$4
shift 4

errors=$(mktemp)
# Prints a field of an API answer. Returns 1 only when GitHub says 404.
lookup() {
  local answer
  if answer=$(gh api "$1" --jq "$2" 2>"$errors"); then printf '%s\n' "$answer"; return 0; fi
  if grep -q 'HTTP 404' "$errors"; then return 1; fi
  cat "$errors" >&2
  return 2
}
# The commit a tag stands for. An annotated tag is an object of its own, so
# its ref alone doesn't say. The ref is asked for first: only there does GitHub
# answer 404 when there is no tag.
tagged_commit() {
  lookup "repos/$GITHUB_REPOSITORY/git/ref/tags/$tag" .ref >/dev/null || return
  lookup "repos/$GITHUB_REPOSITORY/commits/tags/$tag" .sha || return 2
}

state=0; lookup "repos/$GITHUB_REPOSITORY/releases/tags/$tag" .id >/dev/null || state=$?
case $state in
  0) echo "$tag is already released. Bump the version for a new release." >&2; exit 1 ;;
  1) ;;
  *) echo "GitHub didn't say whether $tag is released. Nothing was published." >&2; exit 1 ;;
esac

# A draft from an earlier try has no tag yet and isn't found by its name.
draft=$(lookup "repos/$GITHUB_REPOSITORY/releases?per_page=100" ".[]|select(.draft and .tag_name==\"$tag\").id") ||
  { echo "GitHub didn't say whether there is a draft of $tag. Nothing was published." >&2; exit 1; }
if [ -n "$draft" ]; then
  echo "There is a draft of $tag from an earlier try. Look at it, delete it and run this again." >&2
  exit 1
fi

state=0; commit=$(tagged_commit) || state=$?
case $state in
  0)
    if [ "$commit" != "$GITHUB_SHA" ]; then
      echo "$tag already points at $commit, not $GITHUB_SHA. Bump the version." >&2
      exit 1
    fi ;;
  1) ;;
  *) echo "GitHub didn't say whether the tag $tag exists. Nothing was published." >&2; exit 1 ;;
esac

# A draft first. GitHub can lock a release once it is public, and then no file
# can be added and nothing can be taken back.
gh release create "$tag" "$@" --draft --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" \
  --title "$title" --notes-file "$notes"

# --target only counts when the tag is new. If someone made the tag in the
# meantime, the release stays a draft that only maintainers see.
state=0; commit=$(tagged_commit) || state=$?
if [ "$state" -gt 1 ] || { [ "$state" -eq 0 ] && [ "$commit" != "$GITHUB_SHA" ]; }; then
  echo "$tag points at ${commit:-an unknown commit}, not $GITHUB_SHA. The release was left as a draft." >&2
  exit 1
fi
gh release edit "$tag" --draft=false --latest="$latest" --repo "$GITHUB_REPOSITORY"

commit=$(tagged_commit) || commit=unknown
if [ "$commit" != "$GITHUB_SHA" ]; then
  echo "$tag points at $commit, not $GITHUB_SHA. Take the release down by hand." >&2
  exit 1
fi
echo "Published $tag: https://github.com/$GITHUB_REPOSITORY/releases/tag/$tag" >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
