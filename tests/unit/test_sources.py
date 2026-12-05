"""Source repository normalization and safety tests."""

import pytest

from app.backends.github_actions.sources import resolve_source_inputs
from app.core.exceptions import UnsupportedTargetError
from app.schemas.build import BuildCommandV1


def _command(**changes) -> BuildCommandV1:
    values = {
        "name": "Weather",
        "version": "1.0.0",
        "extension": "apk",
        "prompt_value": "Build the supplied weather project",
    }
    values.update(changes)
    return BuildCommandV1.model_validate(values)


def test_defaults_to_explicit_sample_template() -> None:
    source = resolve_source_inputs(_command(), "example/builder")
    assert source.repository == "example/builder"
    assert source.subdirectory == "templates/flutter_counter"
    assert source.project_name == "generated_app"


def test_resolves_real_github_project_subdirectory() -> None:
    command = _command(
        source_code_reference="https://github.com/example/weather",
        metadata={
            "source_subdirectory": "examples/weather_app",
            "source_ref": "release-1.0",
            "project_name": "weather_app",
        },
    )
    source = resolve_source_inputs(command, "example/builder")
    assert source.repository == "example/weather"
    assert source.ref == "release-1.0"
    assert source.subdirectory == "examples/weather_app"
    assert source.project_name == "weather_app"


def test_supports_repo_owner_repository_reference() -> None:
    source = resolve_source_inputs(_command(source_code_reference="repo://example/weather"), "x/y")
    assert source.repository == "example/weather"


@pytest.mark.parametrize(
    "reference",
    [
        "https://example.com/owner/repository",
        "https://github.com/owner/repository/archive/main.zip",
        "https://user@github.com/owner/repository",
        "git@github.com:owner/repository.git",
    ],
)
def test_rejects_unsupported_or_credential_bearing_sources(reference: str) -> None:
    with pytest.raises(UnsupportedTargetError):
        resolve_source_inputs(_command(source_code_reference=reference), "example/builder")


@pytest.mark.parametrize("subdirectory", ["../secret", "a/../../secret", "/absolute", "a;rm"])
def test_rejects_unsafe_source_subdirectories(subdirectory: str) -> None:
    command = _command(metadata={"source_subdirectory": subdirectory})
    with pytest.raises(UnsupportedTargetError):
        resolve_source_inputs(command, "example/builder")


def test_rejects_unsafe_project_name() -> None:
    command = _command(metadata={"project_name": "Weather;echo"})
    with pytest.raises(UnsupportedTargetError):
        resolve_source_inputs(command, "example/builder")
