#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p ../dist-extensions
out="$(cd ../dist-extensions && pwd)"
for name in chrome vscode; do
  mkdir -p "$out/$name"
  cp "$name"/* "$out/$name/"
  bun build viewer.js --target browser --minify --outfile "$out/$name/viewer.js"
done
(cd "$out/chrome" && zip -q "$out/chrome.zip" manifest.json devtools.* viewer.js panel.html)
cp README.md "$out/vscode/"
(cd "$out/vscode" && bunx --bun @vscode/vsce@3.6.2 package --no-dependencies --allow-missing-repository --out "$out/sync-store-devtools.vsix")
