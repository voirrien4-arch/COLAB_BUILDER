"""Framework detection from an existing project tree or explicit command fields."""

from __future__ import annotations

from pathlib import Path

from app.core.exceptions import UnsupportedTargetError
from app.schemas.build import BuildCommandV1

ANDROID_MARKERS = {
    "pubspec.yaml": "flutter",
    "android/build.gradle": "native",
    "android/app/build.gradle.kts": "native",
    "package.json": "react-native-or-capacitor",
}
WEB_MARKERS = {
    "pubspec.yaml": "flutter",
    "package.json": "node",
    "angular.json": "angular",
    "vite.config.ts": "vite",
    "next.config.js": "next",
    "nuxt.config.ts": "nuxt",
}


def detect_framework(command: BuildCommandV1, project_root: Path | None = None) -> str:
    """Resolve the effective framework: explicit > project markers > per-target default.

    `prompt_value` is natural language and is NEVER used to pick a toolchain by itself;
    auto-detection only inspects real project files when a source_code_reference exists.
    """
    if command.framework != "auto":
        return command.framework
    if project_root is not None and project_root.exists():
        for marker, fw in ANDROID_MARKERS.items():
            if (project_root / marker).exists():
                if fw == "react-native-or-capacitor":
                    pkg = project_root / "package.json"
                    text = pkg.read_text(encoding="utf-8", errors="ignore") if pkg.exists() else ""
                    if "capacitor" in text.lower():
                        return "capacitor"
                    return "react-native"
                return fw
    target = command.targets[0] if command.targets else "android"
    defaults = {
        "android": "flutter",
        "windows": "flutter",
        "ios": "flutter",
        "web": "vite",
    }
    return defaults.get(target, "flutter")


def runner_for_target(target: str) -> str:
    """Runner OS required per target; never build an OS on an incompatible runner."""
    mapping = {
        "android": "ubuntu-latest",
        "web": "ubuntu-latest",
        "windows": "windows-latest",
        "ios": "macos-latest",
    }
    if target not in mapping:
        raise UnsupportedTargetError(f"No runner mapping for target '{target}'")
    return mapping[target]
