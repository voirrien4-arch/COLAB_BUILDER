"""Normalize provider artifact archives into honest downloadable file types."""

from __future__ import annotations

import zipfile
from io import BytesIO
from pathlib import PurePosixPath

from app.core.exceptions import ArtifactValidationError

_SINGLE_FILE_EXTENSIONS = {"apk", "aab", "ipa", "exe", "msi"}
_BUNDLE_EXTENSIONS = {"web", "zip"}


def prepare_artifact(data: bytes, requested_extension: str) -> tuple[bytes, str]:
    """Return delivered bytes and their real extension.

    GitHub Actions wraps every uploaded artifact in ZIP. Single-file native artifacts
    are unwrapped. Web and multi-file Windows releases remain ZIP bundles because their
    runtime assets must stay together. An unsigned Xcode archive is never relabeled IPA.
    """
    extension = requested_extension.lower().lstrip(".")
    if not zipfile.is_zipfile(BytesIO(data)):
        return data, "zip" if extension in _BUNDLE_EXTENSIONS else extension

    try:
        with zipfile.ZipFile(BytesIO(data)) as archive:
            files = [info for info in archive.infolist() if not info.is_dir()]
            if extension in _BUNDLE_EXTENSIONS:
                if not files:
                    raise ArtifactValidationError("Downloaded ZIP bundle is empty")
                return data, "zip"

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
