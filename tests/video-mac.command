#!/bin/bash
# Run from a trusted checkout on macOS. Keep browser profiles and Python packages temporary.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
python3 build.py
python3 -m venv "$tmp/venv"
"$tmp/venv/bin/python" -m pip install --disable-pip-version-check -q selenium==4.35.0
export SE_AVOID_STATS=true
export SE_CACHE_PATH="$tmp/selenium"
if [[ "${1:-}" == "followup" ]]; then
  "$tmp/venv/bin/python" -u tests/effectiveness.py --live --settled || echo "Homepage comparison incomplete"
  "$tmp/venv/bin/python" -u tests/youtube_watch.py --interactive
  exit 0
fi
args=(--strict)
if [[ "${1:-}" == "vimeo" ]]; then
  args=(--player Vimeo)
elif [[ "${1:-}" == "second" ]]; then
  args=(--player "Vimeo second clip")
fi
"$tmp/venv/bin/python" -u tests/video.py --live --headed --interactive "${args[@]}"
