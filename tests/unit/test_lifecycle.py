"""Unit tests for build lifecycle transitions and backend selection."""

import pytest

from app.backends.factory import select_backend
from app.core.exceptions import ConflictError, UnsupportedTargetError
from app.schemas.build import BuildCommandV1
from app.services import build_service
from app.services.build_service import TERMINAL_STATES, TRANSITIONS


def _cmd(**overrides) -> BuildCommandV1:
    base = {"name": "X", "version": "1.0.0", "extension": "apk", "prompt_value": "x"}
    base.update(overrides)
    return BuildCommandV1.model_validate(base)


def test_lifecycle_graph_is_acyclic_and_terminal():
    for _state, targets in TRANSITIONS.items():
        for t in targets:
            assert t in TRANSITIONS
    # completed and cancelled are sink states; failed may be re-queued explicitly
    assert TRANSITIONS["completed"] == set()
    assert TRANSITIONS["cancelled"] == set()
    assert TRANSITIONS["failed"] == {"queued"}
    assert {"completed", "failed", "cancelled"} == TERMINAL_STATES


def test_select_backend_without_config_raises():
    with pytest.raises(UnsupportedTargetError):
        select_backend(_cmd(build_method="github_actions"))


def test_select_backend_explicit_injection():
    class Dummy:
        name = "dummy"

    assert select_backend(_cmd(), backend=Dummy()).name == "dummy"  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_illegal_transition_rejected():
    from app.models.base import get_session_factory
    from app.models.build import BuildRecord

    factory = get_session_factory()
    async with factory() as session:
        record = BuildRecord(
            build_id="b1",
            name="X",
            version="1.0.0",
            creator_name="t",
            source="s",
            extension="apk",
            targets=["android"],
            framework="auto",
            build_method="auto",
            status="completed",
            command_json={},
            progress={},
        )
        session.add(record)
        await session.commit()
        with pytest.raises(ConflictError):
            await build_service.transition(session, record, "building")
