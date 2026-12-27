"""Every write flushes and never commits; the commit boundary stays with the service."""

import uuid
from collections.abc import Callable, Collection
from typing import Any, Generic, TypeVar, cast

from pydantic import BaseModel
from sqlalchemy import CursorResult, and_, delete, event, func, literal, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, SessionTransaction, aliased, class_mapper

from gateway.core.unit_of_work import UnitOfWork, session_for

ModelType = TypeVar("ModelType")
CreateSchemaType = TypeVar("CreateSchemaType", bound=BaseModel)
UpdateSchemaType = TypeVar("UpdateSchemaType", bound=BaseModel)


class BaseRepository(Generic[ModelType, CreateSchemaType, UpdateSchemaType]):
    def __init__(self, db: AsyncSession | UnitOfWork, model_class: type[ModelType]):
        self._db = db
        self.model_class = model_class

    @property
    def db(self) -> AsyncSession:
        if isinstance(self._db, UnitOfWork):
            return session_for(self._db)
        return self._db

    async def get(self, entity_id: Any) -> ModelType | None:
        return await self.db.get(self.model_class, entity_id)

    async def get_all(self, *, skip: int = 0, limit: int = 100) -> list[ModelType]:
        """Ordered by primary key because OFFSET/LIMIT over an unordered query can repeat or omit
        rows across pages.
        """
        primary_key = class_mapper(self.model_class).primary_key
        result = await self.db.execute(select(self.model_class).order_by(*primary_key).offset(skip).limit(limit))
        return list(result.scalars().all())

    async def create(self, obj_in: CreateSchemaType) -> ModelType:
        db_obj = self.model_class(**obj_in.model_dump())
        self.db.add(db_obj)
        await self.db.flush()
        await self.db.refresh(db_obj)
        return db_obj

    async def update(self, db_obj: ModelType, obj_in: UpdateSchemaType | dict[str, Any]) -> ModelType:
        """Only fields the caller set are applied, so a partial update cannot reset a column to its
        schema default.
        """
        update_data = obj_in if isinstance(obj_in, dict) else obj_in.model_dump(exclude_unset=True)

        for field, value in update_data.items():
            setattr(db_obj, field, value)

        self.db.add(db_obj)
        await self.db.flush()
        await self.db.refresh(db_obj)
        return db_obj

    async def delete(self, db_obj: ModelType) -> None:
        await self.db.delete(db_obj)
        await self.db.flush()

    async def count(self) -> int:
        result = await self.db.execute(select(func.count()).select_from(self.model_class))
        return result.scalar_one()

    async def reassign_user(self, from_user_id: str, to_user_id: str, *, column: str = "user_id") -> int:
        """Stage pointing every row whose ``column`` names ``from_user_id`` at ``to_user_id``; how many moved.

        For a user merge, whose caller holds both users and decides what may move.
        """
        owner = getattr(self.model_class, column)
        result = await self.db.execute(
            update(self.model_class)
            .where(owner == from_user_id)
            .values({column: to_user_id})
            .execution_options(synchronize_session=False)
        )
        return cast("CursorResult[Any]", result).rowcount or 0

    async def count_naming_user(self, user_id: str, *, column: str = "user_id") -> int:
        """How many rows name ``user_id`` in ``column``: what :meth:`reassign_user` would move."""
        owner = getattr(self.model_class, column)
        result = await self.db.execute(select(func.count()).select_from(self.model_class).where(owner == user_id))
        return int(result.scalar_one())

    async def has_user_rows_outside(
        self, user_id: str, workspace_ids: Collection[uuid.UUID], *, column: str = "user_id"
    ) -> bool:
        """Whether a row of ``user_id`` sits in a workspace other than these; one with no workspace does not."""
        workspace = getattr(self.model_class, "workspace_id")
        found = await self.db.execute(
            select(literal(1))
            .select_from(self.model_class)
            .where(
                getattr(self.model_class, column) == user_id,
                workspace.is_not(None),
                workspace.not_in(list(workspace_ids)),
            )
            .limit(1)
        )
        return found.first() is not None

    async def workspaces_naming_user(self, user_id: str, *, column: str) -> set[uuid.UUID]:
        """The workspaces of the rows naming ``user_id`` in ``column``."""
        workspace = getattr(self.model_class, "workspace_id")
        owner = getattr(self.model_class, column)
        return set((await self.db.execute(select(workspace).where(owner == user_id).distinct())).scalars())

    async def values_for_user(self, user_id: str, column: str) -> set[Any]:
        """The distinct values ``user_id``'s rows hold in ``column``."""
        rows = await self.db.execute(
            select(getattr(self.model_class, column)).where(getattr(self.model_class, "user_id") == user_id).distinct()
        )
        return set(rows.scalars().all())

    async def shared_with_user(
        self, from_user_id: str, to_user_id: str, *, by: tuple[str, ...]
    ) -> list[tuple[Any, ...]]:
        """The ``by`` values of ``from_user_id``'s rows that ``to_user_id`` also holds a row under.

        What a merge would collide on where a table is unique on ``by`` and the user.
        """
        theirs = aliased(self.model_class)
        columns = [getattr(self.model_class, name) for name in by]
        rows = await self.db.execute(
            select(*columns)
            .join(theirs, and_(*(getattr(theirs, name) == getattr(self.model_class, name) for name in by)))
            .where(getattr(self.model_class, "user_id") == from_user_id, getattr(theirs, "user_id") == to_user_id)
        )
        return [tuple(row) for row in rows.all()]

    async def drop_shared_with_user(self, from_user_id: str, to_user_id: str, *, by: str) -> int:
        """Stage deleting ``from_user_id``'s rows whose ``by`` value ``to_user_id`` also holds; how many went."""
        held = select(getattr(self.model_class, by)).where(getattr(self.model_class, "user_id") == to_user_id)
        result = await self.db.execute(
            delete(self.model_class)
            .where(getattr(self.model_class, "user_id") == from_user_id, getattr(self.model_class, by).in_(held))
            .execution_options(synchronize_session=False)
        )
        return cast("CursorResult[Any]", result).rowcount or 0

    def after_commit(self, callback: Callable[[], None]) -> None:
        """SQLAlchemy fires commit and rollback events for savepoints too, so each is narrowed to
        the outermost transaction the callback was registered in.
        """
        session = self.db.sync_session
        scope = session.get_nested_transaction() or session.get_transaction()
        settled = False

        def committed(committing: Session) -> None:
            nonlocal settled
            if settled or committing.get_nested_transaction() is not None:
                return
            settled = True
            callback()

        def rolled_back(_session: Session, previous: SessionTransaction) -> None:
            nonlocal settled
            transaction = scope
            while transaction is not None:
                if transaction is previous:
                    settled = True
                    return
                transaction = transaction.parent

        event.listen(session, "after_commit", committed)
        event.listen(session, "after_soft_rollback", rolled_back)


__all__ = ["BaseRepository"]
