#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "${BASH_SOURCE[0]%/*}" && pwd)"
cd "$SCRIPT_DIR"

JSON_FILE="stream-links.json"

if [[ ! -f "$JSON_FILE" ]]; then
  echo "Missing $JSON_FILE in $SCRIPT_DIR" >&2
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "jq is required but not installed" >&2
  exit 1
fi

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "yt-dlp is required but not installed" >&2
  exit 1
fi

COURSE_NAME=$(jq -r '.course' "$JSON_FILE" | tr -d '\r')
if [[ -z "$COURSE_NAME" || "$COURSE_NAME" == "null" ]]; then
  echo "Unable to read course name from $JSON_FILE" >&2
  exit 1
fi

safe_name() {
  echo "$1" \
    | tr '[:upper:]' '[:lower:]' \
    | sed -e 's/[^a-z0-9._-]/-/g' -e 's/-\{2,\}/-/g' -e 's/^-\|-$//g'
}

COURSE_DIR="downloads/$(safe_name "$COURSE_NAME")"
mkdir -p "$COURSE_DIR"

jq -c '.items[] | {title, streams}' "$JSON_FILE" | while read -r item; do
  TITLE=$(echo "$item" | jq -r '.title' | tr -d '\r')
  STREAM_URL=$(echo "$item" | jq -r '.streams[0]')

  if [[ -z "$TITLE" || "$TITLE" == "null" ]]; then
    echo "Skipping entry without title" >&2
    continue
  fi

  if [[ -z "$STREAM_URL" || "$STREAM_URL" == "null" ]]; then
    echo "Skipping $TITLE: no stream URL" >&2
    continue
  fi

  DEST_FILE="$(safe_name "$TITLE").mp4"
  DEST_PATH="$COURSE_DIR/$DEST_FILE"

  if [[ -f "$DEST_PATH" ]]; then
    echo "Already downloaded: $DEST_PATH"
    continue
  fi

  echo "Downloading $TITLE -> $DEST_PATH"
  yt-dlp \
    "$STREAM_URL" \
    --referer "https://www.skool.com" \
    -N 16 \
    --merge-output-format mp4 \
    --remux-video mp4 \
    --postprocessor-args "ffmpeg:-movflags +faststart" \
    -o "$DEST_PATH"

done
