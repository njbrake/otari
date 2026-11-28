"""Join the fork's chain with upstream's routing plan on usage rows.

Both heads are kept as they are: the fork's revisions are applied in
production and are not re-parented.

Revision ID: ab733884cd04
Revises: b4b297ed92e7, c4b1e7f20a15
Create Date: 2026-11-28
"""

from collections.abc import Sequence

revision: str = "ab733884cd04"
down_revision: str | Sequence[str] | None = ("b4b297ed92e7", "c4b1e7f20a15")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Nothing to change: this revision only joins the two heads."""


def downgrade() -> None:
    """Nothing to change: this revision only joins the two heads."""
