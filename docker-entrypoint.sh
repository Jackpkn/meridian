#!/bin/sh
set -eu

INVESTORS_DIR="${INVESTORS_CONTEXT_PATH:-/app/investors}"
DATA_DIR="${MERIDIAN_DATA_DIR:-/app/.meridian-data}"
SEED_DIR="/app/seed-investors"

mkdir -p "$INVESTORS_DIR" "$DATA_DIR"

# Seed initial investor mandates into a fresh persistent volume (never overwrites user edits)
if [ -d "$SEED_DIR" ]; then
  if [ ! -f "$INVESTORS_DIR/RULES.md" ] && [ -f "$SEED_DIR/RULES.md" ]; then
    cp "$SEED_DIR/RULES.md" "$INVESTORS_DIR/RULES.md"
  fi
  for dir in "$SEED_DIR"/*; do
    [ -d "$dir" ] || continue
    base="$(basename "$dir")"
    if [ ! -f "$INVESTORS_DIR/$base/profile.json" ]; then
      mkdir -p "$INVESTORS_DIR/$base"
      cp -R "$dir"/. "$INVESTORS_DIR/$base"/
    fi
  done
fi

exec node server.js
