"""Unit tests for security primitives."""

import time

import pytest

from app.core.config import Settings
from app.core.exceptions import AuthenticationError
from app.core.security import (
    constant_time_compare,
    is_safe_external_url,
    safe_filename,
    sign_callback_payload,
    verify_api_key,
    verify_callback_signature,
)


def test_api_key_verification():
    settings = Settings(API_KEYS="k1,k2")
    assert verify_api_key("k1", settings) == "k1"
    with pytest.raises(AuthenticationError):
        verify_api_key("nope", settings)
    with pytest.raises(AuthenticationError):
        verify_api_key(None, settings)


def test_ssrf_guard_blocks_private_and_non_http():
    assert not is_safe_external_url("http://127.0.0.1/x", allowed_hosts=None)
    assert not is_safe_external_url("http://169.254.169.254/latest", allowed_hosts=None)
    assert not is_safe_external_url("file:///etc/passwd", allowed_hosts=None)
    assert not is_safe_external_url("ftp://example.com/x", allowed_hosts=None)
    assert is_safe_external_url("https://example.com/icon.png", allowed_hosts=None)
    assert not is_safe_external_url("https://evil.com/x", allowed_hosts={"example.com"})
    assert is_safe_external_url("https://example.com/x", allowed_hosts={"example.com"})


def test_safe_filename_strips_traversal():
    assert "/" not in safe_filename("../../etc/passwd", "apk")
    assert safe_filename("..", "apk") == "app.apk"
    name = safe_filename("My App; rm -rf /", "apk")
    assert ";" not in name and " " not in name


def test_callback_signature_roundtrip():
    body = b'{"event":"build.completed"}'
    ts = int(time.time())
    sig = sign_callback_payload(body, "secret", ts)
    assert verify_callback_signature(body, "secret", ts, sig)
    assert not verify_callback_signature(body, "secret", ts, "0" * 64)
    assert not verify_callback_signature(body, "wrong", ts, sig)
    assert not verify_callback_signature(body, "secret", ts - 1000, sig)


def test_constant_time_compare():
    assert constant_time_compare("abc", "abc")
    assert not constant_time_compare("abc", "abd")
