from __future__ import annotations

import contextlib
from dataclasses import dataclass
from typing import TYPE_CHECKING

from sqlalchemy import func, select, update

from gateway.core.database import DATABASE_ERRORS, describe_database_error
from gateway.log_config import logger
from gateway.models.api_keys import APIKey
from gateway.models.inference import BatchRecord

if TYPE_CHECKING:
    import uuid
    from collections.abc import Collection, Iterable, Mapping
    from decimal import Decimal
    from typing import Any

    from sqlalchemy.ext.asyncio import AsyncSession

# Stamped on provider batches at creation so ownership can be checked for a batch with no stored
# record.
OWNER_METADATA_KEY = "otari_user_id"


async def record_batch(
    db: AsyncSession,
    *,
    batch_id: str,
    provider: str,
    user_id: str,
    api_key_id: str | None,
    model: str,
    workspace_id: uuid.UUID | None = None,
    data_location: str | None = None,
    held: Decimal | None = None,
    hold_id: str | None = None,
    estimate: Decimal | None = None,
    deployment_paid: bool,
) -> bool:
    """Best-effort since the provider already accepted the batch: a failed write does not fail the
    request and ownership falls back to the metadata marker.
    """
    for attempt in (1, 2):
        if attempt == 2:
            with contextlib.suppress(*DATABASE_ERRORS):
                if await get_batch_record(db, batch_id) is not None:
                    return True
        db.add(
            BatchRecord(
                id=batch_id,
                provider=provider,
                user_id=user_id,
                api_key_id=api_key_id,
                model=model,
                workspace_id=workspace_id,
                data_location=data_location,
                held=held if held else None,
                hold_id=hold_id if held else None,
                estimate=estimate,
                deployment_paid=deployment_paid,
            )
        )
        try:
            await db.commit()
        except DATABASE_ERRORS as exc:
            with contextlib.suppress(*DATABASE_ERRORS):
                await db.rollback()
            logger.warning("Failed to persist batch record for '%s': %s", batch_id, describe_database_error(exc))
        else:
            return True
    return False


async def get_batch_record(db: AsyncSession, batch_id: str) -> BatchRecord | None:
    return (await db.execute(select(BatchRecord).where(BatchRecord.id == batch_id))).scalar_one_or_none()


async def get_batch_records(db: AsyncSession, batch_ids: Iterable[str]) -> dict[str, BatchRecord]:
    ids = list(batch_ids)
    if not ids:
        return {}
    rows = (await db.execute(select(BatchRecord).where(BatchRecord.id.in_(ids)))).scalars().all()
    return {row.id: row for row in rows}


class BatchUserMergeListener:
    """Moves a merged user's batch records inside the caller's transaction, so the user merged into owns the batches.

    A batch created before batch records existed has none, and is found by the
    owner the provider's own metadata names; such a batch stays reachable only
    by the merged user.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def rows_elsewhere(self, user_id: str, workspace_ids: Collection[uuid.UUID]) -> list[str]:
        """The tables holding a row of ``user_id`` in a workspace other than these."""
        found = await self._db.execute(
            select(BatchRecord.user_id)
            .where(
                BatchRecord.user_id == user_id,
                BatchRecord.workspace_id.is_not(None),
                BatchRecord.workspace_id.not_in(list(workspace_ids)),
            )
            .limit(1)
        )
        return ["batches"] if found.first() is not None else []

    async def user_merged(
        self, from_user_id: str, to_user_id: str, *, preview: bool, resumed: bool
    ) -> Mapping[str, int]:
        """Point every batch of ``from_user_id`` at ``to_user_id``, or with ``preview`` count them."""
        if preview:
            found = await self._db.execute(
                select(func.count()).select_from(BatchRecord).where(BatchRecord.user_id == from_user_id)
            )
            return {"batches": int(found.scalar_one())}
        result = await self._db.execute(
            update(BatchRecord)
            .where(BatchRecord.user_id == from_user_id)
            .values(user_id=to_user_id)
            .execution_options(synchronize_session=False)
        )
        return {"batches": getattr(result, "rowcount", 0) or 0}

    async def merge_committed(self) -> None:
        """Nothing to do once the merge commits."""


def owns_batch(metadata: Mapping[str, Any] | None, user_id: str | None) -> bool:
    """A batch without the ``OWNER_METADATA_KEY`` entry (made before stamping, outside Otari, or on
    a provider that drops metadata) admits no non-master key.
    """
    owner = (metadata or {}).get(OWNER_METADATA_KEY)
    requester = str(user_id) if user_id else None
    return owner is not None and owner == requester


@dataclass(frozen=True, slots=True)
class BatchPrincipal:
    """Captured before a route releases its session: a failed commit rolls back and expires every
    ORM object, so reading the key afterwards would raise.
    """

    user_id: str | None
    workspace_id: uuid.UUID | None

    @classmethod
    def of(cls, api_key: APIKey | None) -> BatchPrincipal:
        if api_key is None:
            return cls(user_id=None, workspace_id=None)
        return cls(user_id=api_key.user_id, workspace_id=api_key.workspace_id)


def record_visible_to(record: BatchRecord, principal: BatchPrincipal) -> bool:
    """A NULL ``workspace_id`` names no workspace to match, so it admits no key."""
    if principal.user_id is None:
        return False
    return (
        record.user_id == principal.user_id
        and record.workspace_id is not None
        and record.workspace_id == principal.workspace_id
    )
