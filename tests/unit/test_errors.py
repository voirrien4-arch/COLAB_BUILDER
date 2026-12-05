"""Unit tests for the error classifier."""

from app.orchestrator.errors import classify_error, unknown_error


def test_classifies_gradle_and_signing():
    assert classify_error("error: Gradle version 8.0 is required").code == "ANDROID_GRADLE_VERSION"
    assert classify_error("Failed to read keystore").code == "ANDROID_SIGNING"
    assert classify_error("java.lang.OutOfMemoryError: Java heap space").code == "ANDROID_OOM"
    assert classify_error("API rate limit exceeded for user").code == "GITHUB_RATE_LIMIT"
    assert classify_error("No signing certificate found").code == "IOS_SIGNING"


def test_unknown_error_fallback():
    sig = unknown_error("some weird failure\nlast line here")
    assert sig.code == "UNKNOWN_BUILD_ERROR"
    assert classify_error("totally novel error text") is None
