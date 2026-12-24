"""Join the fork's chain with upstream's through v0.80.0.

Both heads are kept as they are: the fork's revisions are applied in
production and are not re-parented.

Both chains index ``usage_logs`` by workspace and time, under different names,
and the models keep upstream's. Production renames its index in
``f9c5e1b74a03``; a fresh database builds the fork's after it, and drops it here.

Revision ID: e1a5c9d3f7b2
Revises: 6af767407088, d3a7c9e1f5b2
Create Date: 2026-12-20
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e1a5c9d3f7b2"
down_revision: str | Sequence[str] | None = ("6af767407088", "d3a7c9e1f5b2")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "usage_logs"
_FORK = "ix_usage_logs_workspace_id_timestamp"
_UPSTREAM = "ix_usage_logs_workspace_timestamp"


def _rename(old: str, new: str) -> bool:
    """Rename the index where only ``old`` exists, and say whether it did. SQLite cannot."""
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return False
    names = {index["name"] for index in sa.inspect(bind).get_indexes(_TABLE)}
    if old not in names or new in names:
        return False
    op.execute(f"ALTER INDEX {old} RENAME TO {new}")
    return True


def upgrade() -> None:
    with op.get_context().autocommit_block():
        if not _rename(_FORK, _UPSTREAM):
            op.drop_index(_FORK, table_name=_TABLE, postgresql_concurrently=True, if_exists=True)


def downgrade() -> None:
    """Give the index the name the fork's chain knows; ``f9c5e1b74a03`` drops upstream's where it is left."""
    with op.get_context().autocommit_block():
        if not _rename(_UPSTREAM, _FORK):
            op.create_index(
                _FORK, _TABLE, ["workspace_id", "timestamp"], postgresql_concurrently=True, if_not_exists=True
            )
