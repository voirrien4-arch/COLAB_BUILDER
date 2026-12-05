"""Translate validated source references into safe workflow_dispatch inputs."""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlparse

from app.core.exceptions import UnsupportedTargetError
from app.schemas.build import BuildCommandV1

_REPOSITORY_PART = re.compile(r"^[A-Za-z0-9_.-]{1,100}$")
_PROJECT_NAME = re.compile(r"^[a-z][a-z0-9_]{0,49}$")
_PATH_PART = re.compile(r"^[A-Za-z0-9_.-]+$")
_REF = re.compile(r"^[A-Za-z0-9._/-]{1,100}$")


@dataclass(frozen=True)
class SourceInputs:
    repository: str
    ref: str
    subdirectory: str
    project_name: str


def _metadata_string(command: BuildCommandV1, key: str, default: str) -> str:
    value = command.metadata.get(key, default)
    if not isinstance(value, str):
        raise UnsupportedTargetError(f"metadata.{key} must be a string")
    return value


def _repository_parts(reference: str) -> tuple[str, str]:
    parsed = urlparse(reference)
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise UnsupportedTargetError(
            "source_code_reference must not contain credentials or fragments"
        )
    if parsed.scheme == "https" and parsed.hostname not in {"github.com", "www.github.com"}:
        raise UnsupportedTargetError(
            "Live source builds currently accept public GitHub repository URLs; "
            "archive and other repository hosts require a configured source fetcher"
        )
    if parsed.scheme not in {"https", "repo"}:
        raise UnsupportedTargetError("source_code_reference must use https://github.com or repo://")
    parts = (
        [parsed.netloc, *parsed.path.split("/")]
        if parsed.scheme == "repo"
        else parsed.path.split("/")
    )
    parts = [part for part in parts if part]
    if len(parts) != 2 or not all(_REPOSITORY_PART.fullmatch(part) for part in parts):
        raise UnsupportedTargetError(
            "source_code_reference must identify a repository as owner/repository, "
            "not an archive or file"
        )
    owner, repository = parts
    return owner, repository.removesuffix(".git")


def resolve_source_inputs(command: BuildCommandV1, default_repository: str) -> SourceInputs:
    repository = default_repository
    subdirectory = _metadata_string(command, "source_subdirectory", ".")
    if command.source_code_reference:
        owner, name = _repository_parts(command.source_code_reference)
        repository = f"{owner}/{name}"
    elif subdirectory == ".":
        subdirectory = "templates/flutter_counter"

    if subdirectory != ".":
        parts = subdirectory.split("/")
        if any(part in {"", ".", ".."} or not _PATH_PART.fullmatch(part) for part in parts):
            raise UnsupportedTargetError(
                "metadata.source_subdirectory must be a safe relative path"
            )

    ref = _metadata_string(command, "source_ref", "main")
    if (
        not _REF.fullmatch(ref)
        or ref.startswith(("-", "/"))
        or ref.endswith("/")
        or "//" in ref
        or ".." in ref
    ):
        raise UnsupportedTargetError("metadata.source_ref is not a safe Git ref")

    project_name = _metadata_string(command, "project_name", "generated_app")
    if not _PROJECT_NAME.fullmatch(project_name):
        raise UnsupportedTargetError(
            "metadata.project_name must be a valid Dart package name (lowercase snake_case)"
        )
    return SourceInputs(repository, ref, subdirectory, project_name)
