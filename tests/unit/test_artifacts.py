"""Artifact archive normalization tests."""

import zipfile
from io import BytesIO

import pytest

from app.core.exceptions import ArtifactValidationError
from app.orchestrator.artifacts import prepare_artifact


def _zip(entries: dict[str, bytes]) -> bytes:
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return buffer.getvalue()


def test_unwraps_single_apk_from_github_zip() -> None:
    result, extension = prepare_artifact(_zip({"app-release.apk": b"apk-binary-content"}), "apk")
    assert result == b"apk-binary-content"
    assert extension == "apk"


def test_keeps_web_bundle_as_zip() -> None:
    payload = _zip({"index.html": b"<!doctype html>", "main.dart.js": b"javascript"})
    result, extension = prepare_artifact(payload, "web")
    assert result == payload
    assert extension == "zip"


def test_keeps_windows_runtime_bundle_as_zip() -> None:
    payload = _zip({"runner.exe": b"MZ executable", "flutter_windows.dll": b"library"})
    result, extension = prepare_artifact(payload, "exe")
    assert result == payload
    assert extension == "zip"


def test_unwraps_standalone_windows_executable() -> None:
    result, extension = prepare_artifact(_zip({"app.exe": b"MZ standalone"}), "exe")
    assert result == b"MZ standalone"
    assert extension == "exe"


def test_keeps_windows_bundle_with_multiple_executables() -> None:
    payload = _zip({"runner.exe": b"MZ runner", "helper.exe": b"MZ helper"})
    result, extension = prepare_artifact(payload, "exe")
    assert result == payload
    assert extension == "zip"


def test_rejects_unsigned_xcarchive_when_ipa_was_requested() -> None:
    payload = _zip({"Runner.xcarchive/Info.plist": b"plist"})
    with pytest.raises(ArtifactValidationError):
        prepare_artifact(payload, "ipa")


def test_rejects_multiple_matching_native_artifacts() -> None:
    payload = _zip({"one.apk": b"first", "two.apk": b"second"})
    with pytest.raises(ArtifactValidationError):
        prepare_artifact(payload, "apk")


def test_accepts_raw_non_zip_backend_artifact() -> None:
    payload = b"raw-backend-artifact"
    result, extension = prepare_artifact(payload, "apk")
    assert result == payload
    assert extension == "apk"


def test_unwraps_single_msix_and_deb_from_github_zip() -> None:
    result, ext = prepare_artifact(_zip({"app.msix": b"msix-bytes"}), "msix")
    assert (result, ext) == (b"msix-bytes", "msix")
    result, ext = prepare_artifact(_zip({"app.deb": b"deb-bytes"}), "deb")
    assert (result, ext) == (b"deb-bytes", "deb")


def test_github_zip_wrapper_is_never_relabelled_tar_or_gz() -> None:
    payload = _zip({"src/main.py": b"print('hi')"})
    result, ext = prepare_artifact(payload, "tar")
    assert (result, ext) == (payload, "zip")
    result, ext = prepare_artifact(payload, "gz")
    assert (result, ext) == (payload, "zip")


def test_raw_tar_bytes_keep_tar_extension() -> None:
    payload = b"ustar-raw-archive-bytes"
    result, ext = prepare_artifact(payload, "tar")
    assert (result, ext) == (payload, "tar")
