#!/usr/bin/env bash
# Compila, prueba y publica dist/ en la rama gh-pages (no usa GitHub Actions).
set -euo pipefail
npm test
npm run build
touch dist/.nojekyll
TMP=$(mktemp -d)
cp -r dist/. "$TMP"
REMOTE=$(git remote get-url origin)
cd "$TMP"
git init -q -b gh-pages
git add -A
git commit -q -m "Publicar $(date +%Y-%m-%d)"
git push -q -f "$REMOTE" gh-pages
echo "Publicado."
