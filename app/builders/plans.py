"""Per-platform build plans: structured, injection-safe argument arrays.

prompt_value is untrusted natural language: it is passed to the workflow as data
inside the JSON payload only. It is NEVER interpolated into a shell command.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.builders.detect import runner_for_target
from app.core.exceptions import UnsupportedTargetError


@dataclass(frozen=True)
class BuildPlan:
    target: str
    runner: str
    extension: str
    steps: tuple[tuple[str, ...], ...]  # each step is a structured argv tuple
    caches: tuple[str, ...] = field(default_factory=tuple)
    needs_signing: bool = False


def plan_for(extension: str, framework: str, targets: list[str]) -> BuildPlan:
    target = targets[0] if targets else "android"
    runner = runner_for_target(target)
    fw = framework if framework != "auto" else "flutter"

    if target == "android":
        if extension not in {"apk", "aab"}:
            raise UnsupportedTargetError(f"extension {extension} is not an Android artifact")
        if fw == "flutter":
            cmd = (
                ("flutter", "build", "apk", "--release")
                if extension == "apk"
                else ("flutter", "build", "appbundle", "--release")
            )
            return BuildPlan(
                target, runner, extension, (cmd,), caches=("gradle", "pub"), needs_signing=True
            )
        if fw in {"kotlin", "java", "native"}:
            gradle = (
                ("./gradlew", "assembleRelease")
                if extension == "apk"
                else ("./gradlew", "bundleRelease")
            )
            return BuildPlan(
                target, runner, extension, (gradle,), caches=("gradle",), needs_signing=True
            )
        if fw in {"react-native", "capacitor"}:
            return BuildPlan(
                target,
                runner,
                extension,
                (
                    ("npm", "ci"),
                    ("npx", "react-native", "build-android", "--mode=release")
                    if fw == "react-native"
                    else ("npm", "run", "build"),
                ),
                caches=("npm", "gradle"),
                needs_signing=True,
            )
        raise UnsupportedTargetError(f"framework {fw} cannot produce {extension} on android")

    if target == "windows":
        if extension not in {"exe", "msi"}:
            raise UnsupportedTargetError(f"extension {extension} is not a Windows artifact")
        if fw == "flutter":
            return BuildPlan(
                target,
                runner,
                extension,
                (("flutter", "build", "windows", "--release"),),
                caches=("pub",),
            )
        if fw in {"dotnet", "csharp"}:
            return BuildPlan(
                target,
                runner,
                extension,
                (("dotnet", "publish", "-c", "Release", "-r", "win-x64", "--self-contained"),),
                caches=("nuget",),
            )
        if fw == "electron":
            return BuildPlan(
                target,
                runner,
                extension,
                (("npm", "ci"), ("npx", "electron-builder", "--win")),
                caches=("npm",),
            )
        raise UnsupportedTargetError(f"framework {fw} cannot produce {extension} on windows")

    if target == "ios":
        if extension != "ipa":
            raise UnsupportedTargetError("iOS target only produces ipa")
        if fw in {"swift", "flutter", "react-native"}:
            return BuildPlan(
                target,
                runner,
                "ipa",
                (
                    ("flutter", "build", "ipa", "--release")
                    if fw == "flutter"
                    else (
                        "xcodebuild",
                        "-scheme",
                        "Runner",
                        "-archivePath",
                        "build/Runner.xcarchive",
                        "archive",
                    ),
                ),
                caches=("cocoapods",),
                needs_signing=True,
            )
        raise UnsupportedTargetError(f"framework {fw} cannot produce ipa on ios")

    if target == "web":
        if extension not in {"web", "zip"}:
            raise UnsupportedTargetError(f"extension {extension} is not a web artifact")
        if fw == "flutter":
            return BuildPlan(
                target, runner, "web", (("flutter", "build", "web", "--release"),), caches=("pub",)
            )
        return BuildPlan(
            target, runner, "zip", (("npm", "ci"), ("npm", "run", "build")), caches=("npm",)
        )

    raise UnsupportedTargetError(f"unsupported target {target}")
