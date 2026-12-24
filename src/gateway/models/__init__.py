"""Importing any module in this package registers every table. A table module missing from the
import list looks deleted to Alembic, which proposes dropping its tables.
"""

from gateway.models import (  # noqa: F401
    api_keys,
    audit,
    budgets,
    catalog,
    files,
    guardrails,
    health_checks,
    identity,
    inference,
    mcp_catalog,
    organizations,
    platform,
    playground,
    preferences,
    pricing,
    provider_keys,
    providers,
    rate_limits,
    routing,
    saved_views,
    tenancy,
    tools,
    traces,
    update_check,
    usage,
    users,
    vector_stores,
)
