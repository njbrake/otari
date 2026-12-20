"""Index a workspace's requests by time, with a smaller index for tool reads.

Fork: built ``CONCURRENTLY`` with the same handling of a pre-built or invalid
index as ``a3d5f7b9c1e2``, because the old version serves while this runs. The
fork already has the first index, as ``ix_usage_logs_workspace_id_timestamp``, so
that one is renamed where it exists. A fresh database reaches ``a3d5f7b9c1e2``
after this revision, so the join ``e1a5c9d3f7b2`` drops the second copy there.

Revision ID: f9c5e1b74a03
Revises: c4f8a2d6e1b9
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f9c5e1b74a03"
down_revision: str | Sequence[str] | None = "c4f8a2d6e1b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_WORKSPACE = "ix_usage_logs_workspace_timestamp"
_FORK_WORKSPACE = "ix_usage_logs_workspace_id_timestamp"
_TOOLS = "ix_usage_logs_workspace_tools_timestamp"


def _index_is_valid(name: str) -> bool | None:
    """Whether the index can serve reads, or None where there is no index of that name."""
    return (
        op.get_bind()
        .execute(sa.text("SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass(:name)"), {"name": name})
        .scalar()
    )


def _build(name: str, where: sa.TextClause | None = None) -> None:
    if _index_is_valid(name) is False:
        op.drop_index(name, table_name="usage_logs", postgresql_concurrently=True)
    op.create_index(
        name,
        "usage_logs",
        ["workspace_id", "timestamp"],
        postgresql_concurrently=True,
        postgresql_where=where,
        if_not_exists=True,
    )


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        op.create_index(_WORKSPACE, "usage_logs", ["workspace_id", "timestamp"], if_not_exists=True)
        return
    with op.get_context().autocommit_block():
        if _index_is_valid(_FORK_WORKSPACE) and _index_is_valid(_WORKSPACE) is None:
            op.execute(f"ALTER INDEX {_FORK_WORKSPACE} RENAME TO {_WORKSPACE}")
        else:
            _build(_WORKSPACE)
        _build(_TOOLS, sa.text("CAST((billing_meters ->> 'tools') AS VARCHAR) IS NOT NULL"))


def downgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        op.drop_index(_WORKSPACE, table_name="usage_logs", if_exists=True)
        return
    with op.get_context().autocommit_block():
        op.drop_index(_TOOLS, table_name="usage_logs", postgresql_concurrently=True, if_exists=True)
        op.drop_index(_WORKSPACE, table_name="usage_logs", postgresql_concurrently=True, if_exists=True)
