#!/usr/bin/env bash
# Package a Flutter macOS .app into zip (app) / dmg / pkg.
# Usage: package_macos.sh <app_dir> <format> <project_name>
set -euo pipefail

APP_DIR="$1"
FORMAT="$2"
NAME="$3"
APP="$APP_DIR/build/macos/Build/Products/Release/$NAME.app"
OUT="$(cd "$APP_DIR/build/macos" && pwd)"

if [ ! -d "$APP" ]; then
  echo "macOS app bundle not found: $APP" >&2
  exit 1
fi

mkdir -p "$OUT"
case "$FORMAT" in
  app|zip)
    (cd "$APP_DIR/build/macos/Build/Products/Release" && zip -qry "$OUT/$NAME.app.zip" "$NAME.app")
    ;;
  dmg)
    DMG="$OUT/$NAME.dmg"
    TMPDMG="$(mktemp -d)"
    cp -R "$APP" "$TMPDMG/"
    ln -s /Applications "$TMPDMG/Applications"
    hdiutil create -volname "$NAME" -srcfolder "$TMPDMG" -ov -format UDZO "$DMG"
    rm -rf "$TMPDMG"
    ;;
  pkg)
    ROOT="$OUT/pkgroot"
    rm -rf "$ROOT"
    mkdir -p "$ROOT/Applications"
    cp -R "$APP" "$ROOT/Applications/"
    pkgbuild --root "$ROOT" --identifier "ai.colab.$NAME" --version 1.0.0 --install-location / "$OUT/$NAME.pkg"
    ;;
esac

echo "Packaged $FORMAT -> $OUT"
ls -la "$OUT"
