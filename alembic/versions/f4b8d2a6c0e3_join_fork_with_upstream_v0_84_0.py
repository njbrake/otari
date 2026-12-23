"""Join the fork's chain with upstream's through v0.84.0.

Revision ID: f4b8d2a6c0e3
Revises: e1a5c9d3f7b2, c7a9d1f3b5e8
Create Date: 2026-12-23
"""

from collections.abc import Sequence

revision: str = "f4b8d2a6c0e3"
down_revision: str | Sequence[str] | None = ("e1a5c9d3f7b2", "c7a9d1f3b5e8")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""


def downgrade() -> None:
    """Downgrade schema."""
