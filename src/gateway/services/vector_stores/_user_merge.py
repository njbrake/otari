"""Moving a merged user's vector stores onto the user it was merged into."""

import uuid
from collections.abc import Collection, Mapping

from gateway.core.unit_of_work import UnitOfWork
from gateway.repositories.vector_stores import VectorStoreRepositories
from gateway.services.tenancy import existing_workspaces


class VectorStoreUserMergeListener:
    """Moves the stores a merged user created, the files they attached and their ingestion jobs.

    A private store stays reachable only by its creator, which the merge makes the target.
    Runs inside the caller's Unit of Work block.
    """

    def __init__(self, uow: UnitOfWork, repositories: VectorStoreRepositories) -> None:
        self._uow = uow
        self._stores = repositories.stores
        self._files = repositories.files
        self._jobs = repositories.jobs
        self._leftovers = repositories.leftovers
        self._forgotten = repositories.forgotten

    async def rows_elsewhere(self, user_id: str, workspace_ids: Collection[uuid.UUID]) -> list[str]:
        """The tables holding a row of ``user_id`` in a workspace other than these."""
        attached_to = await self._files.stores_with_files_of([user_id])
        # Leftovers and forgotten records outlive their workspace, and one that is gone is no organization's.
        removed_from = await self._leftovers.workspaces_naming_user(user_id, column="created_by")
        forgotten_in = await self._forgotten.workspaces_naming_user(user_id, column="created_by")
        others = await existing_workspaces(self._uow, (removed_from | forgotten_in) - set(workspace_ids))
        found = {
            "vector_stores": await self._stores.has_user_rows_outside(user_id, workspace_ids, column="created_by"),
            "vector_store_files": await self._stores.any_outside(attached_to, workspace_ids),
            "vector_store_jobs": await self._jobs.has_user_rows_outside(user_id, workspace_ids),
            "vector_store_leftovers": not others.isdisjoint(removed_from),
            "forgotten_vector_stores": not others.isdisjoint(forgotten_in),
        }
        return [name for name, outside in found.items() if outside]

    async def user_merged(
        self, from_user_id: str, to_user_id: str, *, preview: bool, resumed: bool
    ) -> Mapping[str, int]:
        """Point every row naming ``from_user_id`` at ``to_user_id``, or with ``preview`` count them."""
        if preview:
            return {
                "vector_stores": await self._stores.count_naming_user(from_user_id, column="created_by"),
                "vector_store_files": await self._files.count_naming_user(from_user_id, column="attached_by"),
                "vector_store_jobs": await self._jobs.count_naming_user(from_user_id),
                "vector_store_leftovers": await self._leftovers.count_naming_user(from_user_id, column="created_by"),
                "forgotten_vector_stores": await self._forgotten.count_naming_user(from_user_id, column="created_by"),
            }
        # Each store before its attachments, the order a deletion of the store takes them in.
        attached_to = await self._files.stores_with_files_of([from_user_id])
        await self._stores.hold_for_creators([from_user_id], attached_to)
        return {
            "vector_stores": await self._stores.reassign_user(from_user_id, to_user_id, column="created_by"),
            "vector_store_files": await self._files.reassign_user(from_user_id, to_user_id, column="attached_by"),
            "vector_store_jobs": await self._jobs.reassign_user(from_user_id, to_user_id),
            # A worker giving up a removal holds it until it has written the record that replaces it.
            "vector_store_leftovers": await self._leftovers.reassign_user(
                from_user_id, to_user_id, column="created_by"
            ),
            "forgotten_vector_stores": await self._forgotten.reassign_user(
                from_user_id, to_user_id, column="created_by"
            ),
        }

    async def merge_committed(self) -> None:
        """Nothing to do once the merge commits."""
