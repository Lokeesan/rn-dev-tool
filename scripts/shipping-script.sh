#!/usr/bin/env bash
set -euo pipefail

TARGET_DIR="/Users/lokeesankaneshmoorthy/Documents/GitHub/customer-app-v4/custom-dev-tool"

next build
cp -R .next/static .next/standalone/.next/static
cp -R public .next/standalone/public

rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -R .next/standalone/. "$TARGET_DIR/"
