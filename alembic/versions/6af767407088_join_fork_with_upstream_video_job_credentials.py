"""Join the fork's chain with upstream's private inference, dispatch time, deferred holds and video job credentials.

Both heads are kept as they are: the fork's revisions are applied in
production and are not re-parented.

Revision ID: 6af767407088
Revises: f44745b964b7, c2e9a4b71f38
Create Date: 2026-12-08
"""

from collections.abc import Sequence

revision: str = "6af767407088"
down_revision: str | Sequence[str] | None = ("f44745b964b7", "c2e9a4b71f38")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Nothing to change: this revision only joins the two heads."""


def downgrade() -> None:
    """Nothing to change: this revision only joins the two heads."""
