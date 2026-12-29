#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Este script debe ejecutarse en macOS (Darwin) para generar el instalador .dmg."
  echo "En Windows o Linux puedes usar el workflow de GitHub Actions: .github/workflows/build-mac.yml"
  exit 1
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Necesitas Node.js (v20+) y npm instalados en macOS."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

if [[ ! -d "node_modules" ]]; then
  echo "Instalando dependencias..."
  npm ci
fi

if [[ ! -f "public/assets/sumikoto.icns" ]]; then
  echo "Generando icono sumikoto.icns..."
  node scripts/generate-icns.cjs
fi

echo "Compilando instaladores de macOS (DMG + ZIP para arm64 y x64)..."
npm run build:mac

echo ""
echo "Instaladores generados en ./release:"
ls -lh release/*.dmg release/*.zip 2>/dev/null || ls -lh release/
