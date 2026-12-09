"""Unit tests for the versioned JSON command contract."""

import pytest
from pydantic import ValidationError

from app.schemas.build import BuildCommandV1


def test_minimal_command_gets_defaults():
    cmd = BuildCommandV1.model_validate(
        {
            "name": "My App",
            "version": "1.0.0",
            "extension": "apk",
            "prompt_value": "do something",
        }
    )
    assert cmd.source == "anonymous"
    assert cmd.framework == "auto"
    assert cmd.targets == ["android"]  # implied by apk
    assert cmd.priority == 0
    assert cmd.memory_enabled is True


@pytest.mark.parametrize("version", ["1.0", "v1.0.0", "1.0.0.0", "abc"])
def test_invalid_versions_rejected(version: str):
    with pytest.raises(ValidationError):
        BuildCommandV1.model_validate(
            {
                "name": "X",
                "version": version,
                "extension": "apk",
                "prompt_value": "x",
            }
        )


@pytest.mark.parametrize(
    "ext,target",
    [
        ("apk", "android"),
        ("aab", "android"),
        ("exe", "windows"),
        ("msi", "windows"),
        ("msix", "windows"),
        ("dll", "windows"),
        ("ipa", "ios"),
        ("dmg", "macos"),
        ("pkg", "macos"),
        ("deb", "linux"),
        ("rpm", "linux"),
        ("appimage", "linux"),
        ("web", "web"),
        ("zip", "web"),
        ("tar", "archive"),
        ("gz", "archive"),
    ],
)
def test_extension_target_mapping(ext: str, target: str):
    cmd = BuildCommandV1.model_validate(
        {
            "name": "X",
            "version": "1.0.0",
            "extension": ext,
            "prompt_value": "x",
        }
    )
    assert target in cmd.targets


def test_unknown_extension_rejected():
    with pytest.raises(ValidationError):
        BuildCommandV1.model_validate(
            {
                "name": "X",
                "version": "1.0.0",
                "extension": "rar",
                "prompt_value": "x",
            }
        )


def test_bad_urls_rejected():
    with pytest.raises(ValidationError):
        BuildCommandV1.model_validate(
            {
                "name": "X",
                "version": "1.0.0",
                "extension": "apk",
                "prompt_value": "x",
                "icon_url": "file:///etc/passwd",
            }
        )
    with pytest.raises(ValidationError):
        BuildCommandV1.model_validate(
            {
                "name": "X",
                "version": "1.0.0",
                "extension": "apk",
                "prompt_value": "x",
                "callback_url": "javascript:alert(1)",
            }
        )


def test_extra_fields_forbidden():
    with pytest.raises(ValidationError):
        BuildCommandV1.model_validate(
            {
                "name": "X",
                "version": "1.0.0",
                "extension": "apk",
                "prompt_value": "x",
                "shell_command": "rm -rf /",
            }
        )


def test_optional_fields_accepted():
    cmd = BuildCommandV1.model_validate(
        {
            "name": "X",
            "version": "2.1.0",
            "extension": "exe",
            "prompt_value": "x",
            "source_request_id": "req-1",
            "project_id": "proj-9",
            "priority": 10,
            "timeout_seconds": 600,
            "signing_profile": "release",
            "source_code_reference": "https://github.com/example/app.git",
            "metadata": {"team": "qa"},
        }
    )
    assert cmd.priority == 10
    assert cmd.metadata == {"team": "qa"}


def test_name_sanitized():
    cmd = BuildCommandV1.model_validate(
        {
            "name": "  My App  ",
            "version": "1.0.0",
            "extension": "web",
            "prompt_value": "x",
        }
    )
    assert cmd.name == "My App"
