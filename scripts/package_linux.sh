#!/usr/bin/env bash
# Package a Flutter Linux release bundle into AppImage / deb / rpm / tar.gz.
# Usage: package_linux.sh <app_dir> <format> <project_name>
set -euo pipefail

APP_DIR="$1"
FORMAT="$2"
NAME="$3"
BUNDLE="$APP_DIR/build/linux/x64/release/bundle"
OUT="$(readlink -f "$APP_DIR/build/linux/x64/release")"

if [ ! -d "$BUNDLE" ]; then
  echo "Linux bundle not found: $BUNDLE" >&2
  exit 1
fi

APP_NAME_DISPLAY="${NAME^}"

make_desktop() {
  cat > "$1/$NAME.desktop" <<EOF
[Desktop Entry]
Name=$APP_NAME_DISPLAY
Exec=$NAME
Type=Application
Categories=Utility;
EOF
}

case "$FORMAT" in
  tar.gz)
    tar -czf "$OUT/$NAME.tar.gz" -C "$BUNDLE" .
    ;;
  deb)
    ROOT="$OUT/debroot"
    rm -rf "$ROOT"
    mkdir -p "$ROOT/usr/lib/$NAME" "$ROOT/usr/bin" "$ROOT/usr/share/applications" "$ROOT/DEBIAN"
    cp -r "$BUNDLE/." "$ROOT/usr/lib/$NAME/"
    ln -sf "/usr/lib/$NAME/$NAME" "$ROOT/usr/bin/$NAME"
    make_desktop "$ROOT/usr/share/applications"
    cat > "$ROOT/DEBIAN/control" <<EOF
Package: $NAME
Version: 1.0.0
Architecture: amd64
Maintainer: ColabAI <noreply@colabai.local>
Description: $APP_NAME_DISPLAY application built by COLAB_BUILDER
EOF
    dpkg-deb --build "$ROOT" "$OUT/$NAME.deb"
    ;;
  rpm)
    RPMBUILD="$(readlink -f "$OUT")/rpmbuild"
    rm -rf "$RPMBUILD"
    mkdir -p "$RPMBUILD"/{BUILD,RPMS,SOURCES,SPECS,SRPMS}
    tar -czf "$RPMBUILD/SOURCES/$NAME.tar.gz" -C "$BUNDLE" .
    cat > "$RPMBUILD/SPECS/$NAME.spec" <<EOF
%define debug_package %{nil}
Name: $NAME
Version: 1.0.0
Release: 1
Summary: $APP_NAME_DISPLAY application built by COLAB_BUILDER
License: Proprietary
Source0: $NAME.tar.gz
%description
$APP_NAME_DISPLAY
%prep
%setup -q -c
%build
%install
mkdir -p %{buildroot}/usr/lib/$NAME %{buildroot}/usr/bin
cp -r %{_builddir}/$NAME-%{version}/* %{buildroot}/usr/lib/$NAME/
ln -sf /usr/lib/$NAME/$NAME %{buildroot}/usr/bin/$NAME
%files
/usr/lib/$NAME
/usr/bin/$NAME
EOF
    rpmbuild --define "_topdir $RPMBUILD" -bb "$RPMBUILD/SPECS/$NAME.spec"
    cp "$RPMBUILD"/RPMS/x86_64/*.rpm "$OUT/$NAME.rpm"
    ;;
  appimage|*)
    APPDIR="$OUT/AppDir"
    rm -rf "$APPDIR"
    mkdir -p "$APPDIR/usr/bin"
    cp -r "$BUNDLE/." "$APPDIR/usr/bin/"
    make_desktop "$APPDIR"
    # minimal icon (PNG 256x256) so the desktop entry is valid
    python3 - "$APPDIR/$NAME.png" <<'PY'
import sys, zlib, struct
p = sys.argv[1]
w = h = 256
raw = b"".join(b"\x00" + b"\x2c\x6f\xb4" * w for _ in range(h))
def chunk(t, d):
    c = struct.pack(">I", len(d)) + t + d
    return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
png = b"\x89PNG\r\n\x1a\n"
png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(raw))
png += chunk(b"IEND", b"")
open(p, "wb").write(png)
PY
    cat > "$APPDIR/AppRun" <<EOF
#!/usr/bin/env bash
HERE="\$(dirname "\$(readlink -f "\$0")")"
exec "\$HERE/usr/bin/$NAME" "\$@"
EOF
    chmod +x "$APPDIR/AppRun"
    TOOL="$OUT/appimagetool"
    curl -sL -o "$TOOL" "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage"
    chmod +x "$TOOL"
    APPIMAGE_EXTRACT_AND_RUN=1 "$TOOL" "$APPDIR" "$OUT/$NAME.AppImage"
    ;;
esac

echo "Packaged $FORMAT -> $OUT"
ls -la "$OUT"
