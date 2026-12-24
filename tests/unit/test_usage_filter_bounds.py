"""A naive datetime reaches asyncpg, which encodes ``timestamptz`` with ``astimezone`` and reads it
as the process's local time, so the same bound would select different rows per deployment.
The count an operator confirms and the delete that re-derives its target set must mean the same
instant.
"""

import uuid
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlmodel import SQLModel

import gateway.models  # noqa: F401  (registers every table on the metadata)
from gateway.api.deps.usage_and_telemetry import get_usage_service
from gateway.core.unit_of_work import UnitOfWork
from gateway.models.usage import UsageLog
from gateway.repositories.usage_and_telemetry.usage_log_repository import UsageFilters, UsageScope, usage_conditions
from gateway.services.usage_admin_service import UsageSelection, _selection_conditions
from gateway.services.usage_and_telemetry import HeavyUsageReads

_NAIVE_START = datetime(2026, 8, 12, 8, 0)
_NAIVE_END = datetime(2026, 8, 13, 8, 0)


def _bound_values(conditions: list[Any]) -> list[datetime]:
    bounds = []
    for condition in conditions:
        value = getattr(getattr(condition, "right", None), "value", None)
        if isinstance(value, datetime):
            bounds.append(value)
    return bounds


def test_list_and_count_filters_pin_a_naive_bound_to_utc() -> None:
    conditions = usage_conditions(
        UsageFilters(start_date=_NAIVE_START, end_date=_NAIVE_END), UsageScope(workspaces=None), "postgresql"
    )
    assert _bound_values(conditions) == [
        _NAIVE_START.replace(tzinfo=UTC),
        _NAIVE_END.replace(tzinfo=UTC),
    ]


def test_list_and_count_filters_keep_the_moment_of_an_offset_bound() -> None:
    offset = timezone(timedelta(hours=-4))
    aware_start = _NAIVE_START.replace(tzinfo=offset)
    conditions = usage_conditions(UsageFilters(start_date=aware_start), UsageScope(workspaces=None), "postgresql")
    assert _bound_values(conditions) == [aware_start]


def test_bulk_selection_pins_the_same_bound_as_the_count() -> None:
    selection = UsageSelection(by_filter=True, start_date=_NAIVE_START, end_date=_NAIVE_END)
    assert _bound_values(_selection_conditions(selection, workspace_ids=())) == [
        _NAIVE_START.replace(tzinfo=UTC),
        _NAIVE_END.replace(tzinfo=UTC),
    ]


@pytest.mark.asyncio
async def test_sqlite_reads_an_offset_bound_as_its_utc_moment() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        async with engine.begin() as conn:
            await conn.run_sync(SQLModel.metadata.create_all)
        async with AsyncSession(engine) as session:
            workspace = uuid.uuid4()
            session.add(
                UsageLog(
                    id="u1",
                    workspace_id=workspace,
                    timestamp=datetime(2026, 2, 28, 20, tzinfo=UTC),
                    model="a",
                    provider="openai",
                    endpoint="/v1/chat/completions",
                    source="gateway",
                    status="success",
                    cost=Decimal("0.01"),
                )
            )
            await session.commit()
            # Midnight five hours east is 19:00 UTC the day before.
            start = datetime(2026, 3, 1, tzinfo=timezone(timedelta(hours=5)))
            filters = UsageFilters(start_date=start, end_date=start + timedelta(hours=3))
            scope = UsageScope(workspaces=[workspace])
            usage = get_usage_service(UnitOfWork(session), HeavyUsageReads(1))
            summary = await usage.summary(filters, scope, bucket="hour", dimensions=["none"])
            assert summary.totals.request_count == 1
            assert await usage.count(filters, scope) == 1
    finally:
        await engine.dispose()
