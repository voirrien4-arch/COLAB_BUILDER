"""Error classification: maps known failure signatures to codes, causes and fixes."""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class ErrorSignature:
    code: str
    severity: str  # info | warning | error | critical
    category: str
    patterns: tuple[str, ...]
    causes: tuple[str, ...]
    suggestions: tuple[str, ...]
    retryable: bool = False


SIGNATURES: list[ErrorSignature] = [
    ErrorSignature(
        "ANDROID_GRADLE_VERSION",
        "error",
        "android",
        (r"Gradle version .* is (required|incompatible)", r"Minimum supported Gradle version"),
        ("AGP/Gradle version mismatch",),
        ("Align the Android Gradle Plugin with the Gradle wrapper version",),
    ),
    ErrorSignature(
        "ANDROID_JDK_MISMATCH",
        "error",
        "android",
        (
            r"Unsupported class file major version",
            r"(Invalid|unsupported) (Java|JDK) version",
            r"JDK 17",
        ),
        ("JDK used by Gradle is incompatible with the AGP version",),
        ("Set org.gradle.java.home to a JDK compatible with AGP",),
    ),
    ErrorSignature(
        "ANDROID_SDK_MISSING",
        "critical",
        "android",
        (r"SDK location not found", r"ANDROID_HOME", r"No installed build tools"),
        ("Android SDK not installed on the runner",),
        ("Install cmdline-tools, platform-tools and the required platform",),
    ),
    ErrorSignature(
        "ANDROID_SIGNING",
        "error",
        "android",
        (r"Keystore", r"signingConfig", r"Key was not", r"Cannot read keystore"),
        ("Missing or wrong keystore/password",),
        ("Provide keystore via secrets; never commit it",),
    ),
    ErrorSignature(
        "ANDROID_OOM",
        "error",
        "android",
        (r"OutOfMemoryError", r"Java heap space", r"GC overhead limit exceeded"),
        ("Gradle daemon ran out of memory",),
        ("Raise org.gradle.jvmargs=-Xmx4g and use a larger runner",),
        retryable=True,
    ),
    ErrorSignature(
        "FLUTTER_TEST_FAILED",
        "error",
        "android",
        (r"\d+ tests? passed, \d+ failed", r"Some tests failed", r"Test failed"),
        ("Application tests failed on the CI runner",),
        ("Fix the failing Dart/Flutter tests before rebuilding",),
    ),
    ErrorSignature(
        "FLUTTER_ANALYSIS_FAILED",
        "error",
        "android",
        (
            r"Dart compiler",
            r"Compilation failed for testPath",
            r"already declared in this scope",
            r"error •",
        ),
        ("Dart compilation or analyzer error in the application source",),
        ("Fix the reported Dart error; run flutter analyze locally on the same SDK",),
    ),
    ErrorSignature(
        "ANDROID_DESUGARING",
        "error",
        "android",
        (
            r"core library desugaring",
            r"checkReleaseAarMetadata",
            r"CheckAarMetadataWorkAction",
            r"isCoreLibraryDesugaringEnabled",
        ),
        (
            "A dependency (androidx.core / flutter_local_notifications) requires "
            "core library desugaring",
        ),
        (
            "Enable isCoreLibraryDesugaringEnabled in android/app/build.gradle.kts and add the "
            "coreLibraryDesugaring desugar_jdk_libs dependency",
        ),
    ),
    ErrorSignature(
        "FLUTTER_PUB_CONFLICT",
        "error",
        "android",
        (r"version solving failed", r"depends on .* but", r"pub get failed"),
        ("Dependency version conflict",),
        ("Run flutter pub upgrade --major-versions or pin compatible versions",),
    ),
    ErrorSignature(
        "LINUX_BUILD_FAILED",
        "error",
        "linux",
        (
            r"flutter build linux",
            r"No supported Linux",
            r"clang|cmake|ninja|pkg-config|libgtk-3",
            r"dpkg-deb|rpmbuild|appimagetool",
            r"AppImage",
        ),
        ("Linux desktop toolchain or packaging tool missing/incompatible",),
        (
            "Install clang/cmake/ninja/pkg-config/libgtk-3-dev on an ubuntu runner; "
            "for AppImage ensure appimagetool runs with APPIMAGE_EXTRACT_AND_RUN=1",
        ),
    ),
    ErrorSignature(
        "MACOS_BUILD_FAILED",
        "error",
        "macos",
        (
            r"flutter build macos",
            r"Xcode",
            r"hdiutil|pkgbuild",
            r"CodeSign",
            r"provisioning profile",
        ),
        ("macOS build or packaging/signing failed on the macOS runner",),
        (
            "Build on macos-latest with Xcode; for signed/notarized artifacts provide "
            "Apple Developer credentials as secrets",
        ),
    ),
    ErrorSignature(
        "IOS_SIGNING",
        "critical",
        "ios",
        (r"provisioning profile", r"code signing", r"No signing certificate", r"Command CodeSign"),
        ("Missing/invalid Apple distribution certificate or profile",),
        ("Store certificate + profile in GitHub secrets; build only on macOS",),
    ),
    ErrorSignature(
        "WINDOWS_MSI_FAILED",
        "error",
        "windows",
        (r"LGHT\d+", r"ICE80", r"WiX (heat|linking|product|component)", r"MSI validation"),
        ("WiX/MSI packaging or silent install validation failed",),
        ("Inspect the installer log; keep x64 components in ProgramFiles64Folder",),
    ),
    ErrorSignature(
        "WINDOWS_MSVC_MISSING",
        "critical",
        "windows",
        (r"MSVC", r"cl\.exe", r"Visual Studio Build Tools", r"MSBuild"),
        ("Windows runner lacks MSVC toolchain",),
        ("Use windows-latest with Visual Studio Build Tools installed",),
    ),
    ErrorSignature(
        "WEB_NPM_CONFLICT",
        "error",
        "web",
        (r"ERESOLVE", r"peer dependency", r"npm ERR!", r"conflicting peer"),
        ("npm dependency conflict or Node version mismatch",),
        ("Use npm ci with a lockfile; pin Node version via .nvmrc",),
    ),
    ErrorSignature(
        "GITHUB_RATE_LIMIT",
        "warning",
        "infrastructure",
        (r"API rate limit exceeded", r"403.*rate limit", r"secondary rate limit"),
        ("GitHub API throttling",),
        ("Use a PAT with higher limits; back off and retry",),
        retryable=True,
    ),
    ErrorSignature(
        "ARTIFACT_EXPIRED",
        "error",
        "infrastructure",
        (r"artifact.*expired", r"410 Gone", r"archive_download_url"),
        ("GitHub artifact download URL expired",),
        ("Always re-upload artifacts to object storage immediately",),
        retryable=True,
    ),
    ErrorSignature(
        "WORKER_TIMEOUT",
        "error",
        "infrastructure",
        (r"timed out", r"deadline exceeded", r"job timeout"),
        ("Build exceeded the configured timeout",),
        ("Increase BUILD_TIMEOUT_SECONDS or optimize the build",),
    ),
    ErrorSignature(
        "NETWORK_TRANSIENT",
        "warning",
        "infrastructure",
        (
            r"getaddrinfo failed",
            r"Name or service not known",
            r"Temporary failure in name resolution",
            r"Server disconnected without sending a response",
            r"Connection reset",
            r"RemoteProtocolError",
            r"ConnectError",
            r"PoolTimeout",
        ),
        ("Transient DNS or network failure reached the build provider",),
        ("Retry automatically; the build continues on the provider",),
        retryable=True,
    ),
]

_COMPILED = [(re.compile(p, re.IGNORECASE), sig) for sig in SIGNATURES for p in sig.patterns]


def classify_error(log_text: str) -> ErrorSignature | None:
    """Return the first matching known signature, or None for unknown errors."""
    for pattern, sig in _COMPILED:
        if pattern.search(log_text):
            return sig
    return None


def unknown_error(log_tail: str) -> ErrorSignature:
    tail = log_tail.strip().splitlines()[-1][:200] if log_tail.strip() else "unknown error"
    return ErrorSignature(
        code="UNKNOWN_BUILD_ERROR",
        severity="error",
        category="generic",
        patterns=(),
        causes=(tail,),
        suggestions=("Inspect the full build log; no known signature matched",),
    )
