from collections.abc import Callable, Collection
from typing import Any

from gateway.repositories.organizations import OrganizationRepositories
from gateway.repositories.users_repository import AccessLists, BudgetUse


class UserAccess:
    def __init__(self, repositories: OrganizationRepositories) -> None:
        self._users = repositories.users

    async def ensure_app_key_owner(self, user_id: str, alias: str) -> bool:
        return await self._users.ensure_app_key_owner(user_id, alias)

    async def lists(self, user_id: str) -> AccessLists | None:
        return await self._users.access_lists(user_id)

    async def lists_of(self, user_ids: Collection[str]) -> dict[str, AccessLists]:
        """These users' access lists, by user id, in one read; an id with no user is absent."""
        return await self._users.access_lists_of(user_ids)

    async def live_lists(self) -> dict[str, AccessLists]:
        return await self._users.live_access_lists()

    async def budget_use(self, user_id: str) -> BudgetUse | None:
        return await self._users.budget_use(user_id)

    async def aliases(self, user_ids: Collection[str]) -> dict[str, str | None]:
        return await self._users.aliases(user_ids)

    def aliases_relation(self) -> object:
        """Every user as ``(id, name)``, for another domain's read to outer-join and order by."""
        return self._users.aliases_relation()

    async def ids_aliased_like(self, term: str, *, limit: int, within: Callable[[Any], Any] | None = None) -> list[str]:
        """Up to ``limit`` ids of the users whose alias contains ``term``, case-insensitive, that ``within`` accepts."""
        return await self._users.ids_aliased_like(term, limit=limit, within=within)

    async def lock_with_end_users(self, user_id: str) -> list[str]:
        return await self._users.lock_with_end_users(user_id)

    async def add_tombstone(self) -> str:
        """The id is new and recorded nowhere else, so nothing links the kept rows to the users they
        came from.
        """
        return await self._users.add_tombstone()

    async def remove(self, user_ids: Collection[str]) -> None:
        await self._users.remove_all(user_ids)
