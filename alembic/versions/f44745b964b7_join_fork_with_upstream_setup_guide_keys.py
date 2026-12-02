"""Join the fork's chain with upstream's delisted models and setup guide keys.

Both heads are kept as they are: the fork's revisions are applied in
production and are not re-parented.

Revision ID: f44745b964b7
Revises: ab733884cd04, 64867fdb472d
Create Date: 2026-12-01
"""

from collections.abc import Sequence

revision: str = "f44745b964b7"
down_revision: str | Sequence[str] | None = ("ab733884cd04", "64867fdb472d")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Nothing to change: this revision only joins the two heads."""


def downgrade() -> None:
    """Nothing to change: this revision only joins the two heads."""
