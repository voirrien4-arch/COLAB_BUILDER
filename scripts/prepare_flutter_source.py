"""Prepare a checked-out Flutter source tree inside an isolated CI runner."""

from __future__ import annotations

import argparse
import os
import re
import subprocess
from pathlib import Path


def _android_permissions(app_dir: Path, pubspec: str) -> None:
    manifest = app_dir / "android/app/src/main/AndroidManifest.xml"
    if not manifest.is_file():
        raise RuntimeError("Android manifest was not generated")
    permissions = {"android.permission.INTERNET"}
    if "geolocator:" in pubspec:
        permissions.update(
            {"android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"}
        )
    text = manifest.read_text(encoding="utf-8")
    additions = [
        f'    <uses-permission android:name="{permission}" />'
        for permission in sorted(permissions)
        if permission not in text
    ]
    if additions:
        marker = "    <application"
        if marker not in text:
            raise RuntimeError("Unexpected Android manifest structure")
        text = text.replace(marker, "\n".join(additions) + "\n" + marker, 1)
        manifest.write_text(text, encoding="utf-8")


def _android_desugaring(app_dir: Path) -> None:
    """Enable core library desugaring in the generated Android app module.

    Recent androidx.core / flutter_local_notifications releases require library
    desugaring; the `flutter create` template does not enable it, which makes
    `:app:checkReleaseAarMetadata` fail on release builds.
    """
    gradle = app_dir / "android/app/build.gradle.kts"
    if not gradle.is_file():
        return
    text = gradle.read_text(encoding="utf-8")
    if "isCoreLibraryDesugaringEnabled" in text:
        return
    # Append a second android{} block (Gradle merges them). compileOptions,
    # compileSdk and isCoreLibraryDesugaringEnabled exist in both the legacy and
    # the AGP 9 new DSL, so this patch compiles under either; we deliberately
    # avoid the deprecated kotlinOptions block, which is a hard error under the
    # new DSL. compileSdk 37 is required by flutter_local_notifications 23.x and
    # androidx.core 1.19.0 (checkReleaseAarMetadata).
    props = app_dir / "android/gradle.properties"
    if props.is_file():
        ptext = props.read_text(encoding="utf-8")
        if "android.suppressUnsupportedCompileSdk" not in ptext:
            props.write_text(
                ptext.rstrip() + "\nandroid.suppressUnsupportedCompileSdk=37\n",
                encoding="utf-8",
            )
    patch = (
        "\nandroid {\n"
        "    compileSdk = 37\n"
        "    compileOptions {\n"
        "        sourceCompatibility = JavaVersion.VERSION_17\n"
        "        targetCompatibility = JavaVersion.VERSION_17\n"
        "        isCoreLibraryDesugaringEnabled = true\n"
        "    }\n"
        "    lint {\n"
        "        checkReleaseBuilds = false\n"
        "    }\n"
        "}\n"
        "dependencies {\n"
        '    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")\n'
        "}\n"
    )
    gradle.write_text(text.rstrip() + "\n" + patch, encoding="utf-8")


def _ios_permissions(app_dir: Path, pubspec: str) -> None:
    if "geolocator:" not in pubspec:
        return
    plist = app_dir / "ios/Runner/Info.plist"
    if not plist.is_file():
        raise RuntimeError("iOS Info.plist was not generated")
    text = plist.read_text(encoding="utf-8")
    key = "NSLocationWhenInUseUsageDescription"
    if key not in text:
        addition = (
            f"\t<key>{key}</key>\n"
            "\t<string>Votre position permet d\u2019afficher la météo locale.</string>\n"
        )
        text = text.replace("</dict>", addition + "</dict>", 1)
        plist.write_text(text, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--app-dir", required=True)
    parser.add_argument("--project-name", required=True)
    parser.add_argument(
        "--platform",
        required=True,
        choices=["android", "windows", "ios", "web", "linux", "macos"],
    )
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,49}", args.project_name):
        raise ValueError("Invalid Dart project name")

    workspace = Path(args.workspace).resolve()
    source_root = (workspace / "_source").resolve()
    app_dir = (workspace / args.app_dir).resolve()
    if source_root not in app_dir.parents:
        raise ValueError("Application source must stay inside the isolated _source directory")
    pubspec_path = app_dir / "pubspec.yaml"
    if not pubspec_path.is_file():
        raise FileNotFoundError(
            f"No pubspec.yaml found in the requested source directory: {app_dir}"
        )
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,49}", args.platform):
        raise ValueError("Invalid platform")
    pubspec = pubspec_path.read_text(encoding="utf-8")

    if not (app_dir / args.platform).is_dir():
        flutter_exe = "flutter.bat" if os.name == "nt" else "flutter"
        subprocess.run(
            [
                flutter_exe,
                "create",
                "--project-name",
                args.project_name,
                "--platforms",
                args.platform,
                ".",
            ],
            cwd=app_dir,
            check=True,
        )
    if args.platform == "android":
        _android_permissions(app_dir, pubspec)
        _android_desugaring(app_dir)
    if args.platform == "ios":
        _ios_permissions(app_dir, pubspec)
    print(f"Prepared Flutter source: {app_dir}")


if __name__ == "__main__":
    main()
