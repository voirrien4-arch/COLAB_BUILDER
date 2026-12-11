"""Normalize provider artifact archives into honest downloadable file types."""

from __future__ import annotations

import zipfile
from io import BytesIO
from pathlib import PurePosixPath

from app.core.exceptions import ArtifactValidationError

_SINGLE_FILE_EXTENSIONS = {
    "apk",
    "aab",
    "ipa",
    "exe",
    "msi",
    "msix",
    "dll",
    "dmg",
    "pkg",
    "deb",
    "rpm",
    "appimage",
}
_BUNDLE_EXTENSIONS = {"web", "zip"}
# Archive formats delivered as a whole; a GitHub ZIP wrapper is never relabeled tar/gz.
_ARCHIVE_EXTENSIONS = {"tar", "gz"}


def prepare_artifact(data: bytes, requested_extension: str) -> tuple[bytes, str]:
    """Return delivered bytes and their real extension.

    GitHub Actions wraps every uploaded artifact in ZIP. Single-file native artifacts
    are unwrapped. Web and multi-file Windows releases remain ZIP bundles because their
    runtime assets must stay together. An unsigned Xcode archive is never relabeled IPA.
    """
    extension = requested_extension.lower().lstrip(".")
    if not zipfile.is_zipfile(BytesIO(data)):
        if extension in _BUNDLE_EXTENSIONS:
            return data, "zip"
        return data, extension  # raw bytes keep their honest extension (incl. tar/gz)

    try:
        with zipfile.ZipFile(BytesIO(data)) as archive:
            files = [info for info in archive.infolist() if not info.is_dir()]
            if extension in _BUNDLE_EXTENSIONS:
                if not files:
                    raise ArtifactValidationError("Downloaded ZIP bundle is empty")
                # Web bundles must keep their runtime assets together: stay ZIP.
                return data, "zip"
            if extension in _ARCHIVE_EXTENSIONS:
                # Unwrap the single real archive inside the GitHub ZIP wrapper.
                inner = [
                    info
                    for info in files
                    if info.filename.endswith((".tar.gz", ".tgz", ".tar"))
                ]
                if len(inner) == 1:
                    real = "tar" if inner[0].filename.endswith(".tar") else "tar.gz"
                    return archive.read(inner[0]), real
                if not files:
                    raise ArtifactValidationError("Downloaded ZIP bundle is empty")
                return data, "zip"
            if extension == "app":
                # A macOS .app ships as one .app.zip inside the GitHub wrapper.
                inner = [info for info in files if info.filename.endswith(".app.zip")]
                if len(inner) == 1:
                    return archive.read(inner[0]), "app.zip"

            matches = [
                info
                for info in files
                if PurePosixPath(info.filename).suffix.lower() == f".{extension}"
            ]
            if extension in _SINGLE_FILE_EXTENSIONS and len(matches) == 1:
                if extension in {"exe", "msi"} and len(files) != 1:
                    return data, "zip"
                return archive.read(matches[0]), extension
            if extension in {"exe", "msi"} and matches:
                return data, "zip"
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError) as exc:
        raise ArtifactValidationError("Downloaded artifact ZIP cannot be read") from exc

    raise ArtifactValidationError(
        f"Build did not produce the requested .{extension} artifact; "
        "an unsigned or differently packaged archive cannot be relabeled"
    )
