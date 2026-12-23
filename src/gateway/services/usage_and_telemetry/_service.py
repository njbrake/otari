"""The usage domain's reads, each in a block of its own on the Unit of Work it was built with."""

import uuid
from collections.abc import AsyncIterator, Collection, Iterable
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import ROUND_CEILING, Decimal

from gateway.core.metered_pricing import quantize_cost
from gateway.core.sql import utc_iso
from gateway.core.unit_of_work import UnitOfWork
from gateway.exceptions.usage_and_telemetry_exceptions import UsageP95RankError, UsageSeriesTooLongError
from gateway.repositories.usage_and_telemetry import (
    KeyNameTraffic,
    NameAttempts,
    ReceiptRow,
    ServedTraffic,
    TaskBudgetRepository,
    TaskContextRepository,
    UsageFilters,
    UsageLogRepository,
    UsageScope,
    UsageSortLabels,
    is_substring_search,
    user_used_within,
)
from gateway.schemas.usage_and_telemetry import (
    BreakdownDimension,
    BreakdownRankBy,
    Bucket,
    LogGroupBy,
    LogGroupOrder,
    Receipt,
    ReceiptDetail,
    ReceiptList,
    ReceiptModel,
    ReceiptSession,
    RequestSettlement,
    SeriesGroupBy,
    SortOrder,
    SummaryDimension,
    TaskBudget,
    TaskBudgetState,
    UsageEntry,
    UsageErrorCodeRow,
    UsageGroupedSeries,
    UsageGroupRow,
    UsageLogGroups,
    UsageSort,
    UsageSummary,
    UsageTotals,
    UsageValueGroups,
    ValueGroupBy,
    read_routing_plan,
)
from gateway.services.api_keys import ApiKeyService
from gateway.services.organizations import UserAccess
from gateway.services.pricing import routing_outcome
from gateway.services.traces import SessionRef
from gateway.services.usage_and_telemetry._model_groups import grouped_models
from gateway.services.usage_and_telemetry._read_gate import HeavyUsageReads
from gateway.services.usage_and_telemetry._search_lines import search_charge_lines
from gateway.services.usage_and_telemetry._speed import (
    SPEED_SAMPLE_CAP,
    SPEED_WINDOW,
    OfferingSpeed,
    speed_by_selector,
)
from gateway.services.usage_and_telemetry._window import (
    MAX_SERIES_POINTS,
    SERIES_TOP_N,
    dense_series,
    error_class_for,
    resolve_window,
)
from gateway.types.traces import SearchChargeLine

# How many rows each breakdown returns before the remainder is folded into a
# single synthesized "other" row (so the tables still reconcile with the totals).
_BREAKDOWN_TOP_N = 100

# Sessions (``source_label``) are an order of magnitude higher-cardinality than
# models or users: one agent workload can open hundreds of them in a month, and
# the interesting signal is a long-ish head ("which tasks burned the budget"),
# not just the top few. Give that dimension a deeper cap so the head is not
# swallowed by the "other" fold.
_SESSION_BREAKDOWN_TOP_N = 250

# Every breakdown a summary can compute, mapped to its top-N cap. A dimension name
# is the ``by_<name>`` response field it fills, so a caller reads the selector and
# the payload with one vocabulary.
_SUMMARY_DIMENSIONS: dict[str, int] = {
    "model": _BREAKDOWN_TOP_N,
    "user": _BREAKDOWN_TOP_N,
    "api_key": _BREAKDOWN_TOP_N,
    "source": _BREAKDOWN_TOP_N,
    "source_label": _SESSION_BREAKDOWN_TOP_N,
    "endpoint": _BREAKDOWN_TOP_N,
    "provider": _BREAKDOWN_TOP_N,
    "channel": _BREAKDOWN_TOP_N,
    "policy": _BREAKDOWN_TOP_N,
    "workspace": _BREAKDOWN_TOP_N,
}

# The failure taxonomy (``errors_by_status_code``) is a GROUP BY pass like the
# breakdowns above, but it groups failures by status code rather than spend by a
# dimension, so it is selectable by name without living in _SUMMARY_DIMENSIONS.
# It is the one dimension whose response field is not ``by_<name>``.
_ERROR_TAXONOMY_DIMENSION = "status_code"
_TOOL_DIMENSION = "tool"
_ALL_SUMMARY_DIMENSIONS: set[str] = set(_SUMMARY_DIMENSIONS) | {_ERROR_TAXONOMY_DIMENSION, _TOOL_DIMENSION}

# How many ids a search may match by label: a search narrows a filter menu, so a
# term that names more than this is one to type more of.
_MAX_NAMED_BY_SEARCH = 500

# A grouped series names its dimension by the column; a breakdown by the response field.
_SERIES_DIMENSIONS: dict[str, str] = {
    "model": "model",
    "user_id": "user",
    "api_key_id": "api_key",
    "source": "source",
    "provider": "provider",
    "workspace_id": "workspace",
    "source_label": "source_label",
    "channel": "channel",
    "policy_name": "policy",
}

MAX_TASK_CONTEXTS_PER_SESSION = 200

_RECEIPT_SESSIONS = 200

# A history budget is what this share of the user's other branches in the repository cost at most.
_HISTORY_QUANTILE = Decimal("0.75")
# Fewer branches than this say too little about what a task costs.
_HISTORY_MIN_TASKS = 5
# How many of a user's branches a budget read adds up.
_HISTORY_MAX_TASKS = 500
_CENT = Decimal("0.01")


def _history_budget(costs: Iterable[Decimal]) -> tuple[Decimal | None, int]:
    """The budget past branches suggest, rounded up to the cent, and how many branches that is read from."""
    paid = sorted(cost for cost in costs if cost > 0)
    if len(paid) < _HISTORY_MIN_TASKS:
        return None, len(paid)
    rank = int((_HISTORY_QUANTILE * len(paid)).to_integral_value(rounding=ROUND_CEILING))
    return paid[rank - 1].quantize(_CENT, rounding=ROUND_CEILING), len(paid)


def _task_budget(rows: Iterable[ReceiptRow], branch: str, limit: Decimal | None) -> TaskBudget:
    """One branch's budget, from the costs of its repository's branches and the limit its user set."""
    spent = Decimal(0)
    others: list[Decimal] = []
    for row in rows:
        if row.branch == branch:
            spent = row.cost
        else:
            others.append(row.cost)
    suggested, tasks = _history_budget(others)
    in_force = limit if limit is not None else suggested
    return TaskBudget(
        spent_usd=float(quantize_cost(spent)),
        limit_usd=None if in_force is None else float(in_force),
        source="set" if limit is not None else "history" if suggested is not None else None,
        suggested_usd=None if suggested is None else float(suggested),
        history_tasks=tasks,
    )


def _utc_window(start_date: datetime | None, end_date: datetime | None) -> tuple[datetime, datetime]:
    # In UTC, not the caller's offset: SQLite compares a bound's wall-clock digits and drops the offset.
    start, end = resolve_window(start_date, end_date)
    return start.astimezone(UTC), end.astimezone(UTC)


class UsageService:
    """Usage rows, read inside a scope the caller derived.

    A breakdown by user or by key is labeled with the user's alias or the key's
    name, read through the domains that own them.
    """

    def __init__(
        self,
        uow: UnitOfWork,
        usage_logs: UsageLogRepository,
        task_contexts: TaskContextRepository,
        task_budgets: TaskBudgetRepository,
        *,
        keys: ApiKeyService,
        users: UserAccess,
        heavy_reads: HeavyUsageReads,
    ) -> None:
        self._uow = uow
        self._usage_logs = usage_logs
        self._task_contexts = task_contexts
        self._task_budgets = task_budgets
        self._keys = keys
        self._users = users
        # Shared by every request this worker serves.
        self._heavy_reads = heavy_reads

    async def _users_named(self, term: str, scope: UsageScope) -> list[str]:
        """The users whose alias contains ``term`` with usage in ``scope``, so no other tenant crowds them out."""
        return await self._users.ids_aliased_like(term, limit=_MAX_NAMED_BY_SEARCH, within=user_used_within(scope))

    async def _keys_named(self, term: str, scope: UsageScope) -> list[str]:
        """The keys whose name contains ``term``, among the workspaces ``scope`` covers."""
        return await self._keys.ids_named_like(term, limit=_MAX_NAMED_BY_SEARCH, workspaces=scope.workspaces)

    async def _searched(self, filters: UsageFilters, scope: UsageScope) -> UsageFilters:
        """``filters`` with the users and keys whose names contain a substring search, read from their domains.

        Called inside an open block. An id search, or none, needs no names.
        """
        refine = filters.refine
        if not is_substring_search(refine.q):
            return filters
        term = (refine.q or "").strip()
        users = await self._users_named(term, scope)
        keys = await self._keys_named(term, scope)
        return replace(filters, refine=replace(refine, q_user_ids=tuple(users), q_api_key_ids=tuple(keys)))

    @asynccontextmanager
    async def _heavy_read(self) -> AsyncIterator[None]:
        """One block of the Unit of Work, opened once this worker's gate admits it."""
        async with self._heavy_reads.turn(self._uow), self._uow:
            yield

    async def reassign_owner(self, user_ids: Collection[str], to_user_id: str) -> None:
        """Move these users' usage onto ``to_user_id``, clearing the caller-supplied fields that could name a person."""
        async with self._uow:
            await self._usage_logs.reassign_owner(user_ids, to_user_id)
            await self._task_contexts.delete_for_users(user_ids)
            await self._task_budgets.delete_for_users(user_ids)

    async def record_task_context(
        self,
        *,
        workspace_id: uuid.UUID,
        user_id: str | None,
        api_key_id: str,
        session_id: str,
        repo: str,
        branch: str,
        observed_at: datetime,
    ) -> bool:
        """The trace id derives from the key's workspace and user, so a report cannot attach to
        another user's or tenant's session.
        """
        now = datetime.now(UTC)
        at = min(observed_at if observed_at.tzinfo else observed_at.replace(tzinfo=UTC), now)
        trace_id = SessionRef("harness", session_id).trace_id(workspace_id, user_id, api_key_id)
        async with self._uow:
            current = await self._task_contexts.latest_at(workspace_id, trace_id, at)
            if current is not None and (current.repo, current.branch) == (repo, branch):
                return False
            if await self._task_contexts.count_for_trace(workspace_id, trace_id) >= MAX_TASK_CONTEXTS_PER_SESSION:
                return False
            return await self._task_contexts.insert_absent(
                workspace_id=workspace_id, trace_id=trace_id, observed_at=at, user_id=user_id, repo=repo, branch=branch
            )

    async def receipts(
        self,
        scope: UsageScope,
        *,
        start_date: datetime | None,
        end_date: datetime | None,
        user_ids: list[str] | None,
        workspace_id: uuid.UUID | None,
        skip: int = 0,
        limit: int,
        budget_user_id: str | None = None,
        budget_window: timedelta | None = None,
    ) -> ReceiptList:
        """Only usage inside a session that reported where it worked is counted, so receipts need
        not add up to the window's spend. With ``budget_user_id``, each branch that user worked on
        or set a budget for also carries their budget. Its spend is theirs alone, read
        ``budget_window`` back and not over the window, so it need not match the row's cost.
        """
        start, end = _utc_window(start_date, end_date)
        filters = UsageFilters(start_date=start, end_date=end, user_id=user_ids, workspace_id=workspace_id)
        by_repo: dict[str, list[ReceiptRow]] = {}
        limits: dict[tuple[str, str], Decimal] = {}
        async with self._heavy_read():
            rows = await self._task_contexts.receipts(filters, scope, skip=skip, limit=limit + 1)
            if budget_user_id is not None and budget_window is not None and rows:
                now = datetime.now(UTC)
                own = replace(filters, start_date=now - budget_window, end_date=now, user_id=[budget_user_id])
                for row in await self._task_contexts.receipts(own, scope, limit=_HISTORY_MAX_TASKS):
                    by_repo.setdefault(row.repo, []).append(row)
                limits = await self._task_budgets.limits_of(scope.workspaces, budget_user_id)
        # A branch is the user's to budget when they spent on it or already set its budget.
        theirs = {(row.repo, row.branch) for repo_rows in by_repo.values() for row in repo_rows} | set(limits)
        return ReceiptList(
            items=[
                Receipt(
                    repo=row.repo,
                    branch=row.branch,
                    cost=float(quantize_cost(row.cost)),
                    tokens=row.tokens,
                    requests=row.requests,
                    sessions=row.sessions,
                    first_activity=utc_iso(row.first_activity),
                    last_activity=utc_iso(row.last_activity),
                    budget=_task_budget(by_repo.get(row.repo, ()), row.branch, limits.get((row.repo, row.branch)))
                    if (row.repo, row.branch) in theirs
                    else None,
                )
                for row in rows[:limit]
            ],
            has_more=len(rows) > limit,
            start=utc_iso(start),
            end=utc_iso(end),
        )

    async def receipt_detail(
        self,
        scope: UsageScope,
        *,
        repo: str,
        branch: str,
        start_date: datetime | None,
        end_date: datetime | None,
        user_ids: list[str] | None,
        workspace_id: uuid.UUID | None,
    ) -> ReceiptDetail | None:
        start, end = _utc_window(start_date, end_date)
        filters = UsageFilters(start_date=start, end_date=end, user_id=user_ids, workspace_id=workspace_id)
        async with self._heavy_read():
            # Totals are read apart from the two lists because each is capped and a total of a
            # capped list is short.
            totals = await self._task_contexts.receipt_totals(filters, scope, repo=repo, branch=branch)
            if totals is None:
                return None
            cost, tokens, requests = totals
            models = await self._task_contexts.receipt_models(
                filters, scope, repo=repo, branch=branch, limit=_BREAKDOWN_TOP_N
            )
            sessions = await self._task_contexts.receipt_sessions(
                filters, scope, repo=repo, branch=branch, limit=_RECEIPT_SESSIONS
            )
            aliases = await self._users.aliases({row.user_id for row in sessions if row.user_id is not None})
        return ReceiptDetail(
            repo=repo,
            branch=branch,
            cost=float(quantize_cost(cost)),
            tokens=tokens,
            requests=requests,
            by_model=[
                ReceiptModel(model=model, cost=float(quantize_cost(spent)), tokens=billed, requests=count)
                for model, spent, billed, count in models
            ],
            sessions=[
                ReceiptSession(
                    trace_id=row.trace_id,
                    user_id=row.user_id,
                    user_alias=aliases.get(row.user_id) if row.user_id is not None else None,
                    cost=float(quantize_cost(row.cost)),
                    tokens=row.tokens,
                    requests=row.requests,
                    first_activity=utc_iso(row.first_activity),
                    last_activity=utc_iso(row.last_activity),
                )
                for row in sessions
            ],
        )

    async def task_budget(
        self, *, workspace_id: uuid.UUID, user_id: str, repo: str, branch: str, window: timedelta
    ) -> TaskBudgetState:
        """What this user means to spend on a branch and has spent on it, with usage read ``window`` back."""
        async with self._uow:
            return await self._task_budget_state(workspace_id, user_id, repo, branch, window)

    async def set_task_budget(
        self,
        *,
        workspace_id: uuid.UUID,
        user_id: str,
        repo: str,
        branch: str,
        limit_usd: float | None,
        window: timedelta,
    ) -> TaskBudgetState:
        """Set this user's budget for a branch, or with None remove it; returns the budget then in force."""
        async with self._uow:
            await self._put_task_budget(workspace_id, user_id, repo, branch, limit_usd)
            return await self._task_budget_state(workspace_id, user_id, repo, branch, window)

    async def set_own_task_budget(
        self, scope: UsageScope, *, user_id: str, repo: str, branch: str, limit_usd: float | None, window: timedelta
    ) -> TaskBudgetState | None:
        """Set a budget in the workspace this user last reported the branch in; None when they reported it in none.

        A person signed in to the dashboard names no workspace, and an agent reads
        the budget of the workspace its key belongs to.
        """
        async with self._uow:
            workspace_id = await self._task_contexts.latest_workspace(scope.workspaces, user_id, repo, branch)
            if workspace_id is None:
                return None
            if limit_usd is None:
                # The receipt list shows the budget set last in any workspace of the scope, so clear them all.
                await self._task_budgets.remove_in(scope.workspaces, user_id, repo, branch)
            else:
                await self._put_task_budget(workspace_id, user_id, repo, branch, limit_usd)
            return await self._task_budget_state(workspace_id, user_id, repo, branch, window)

    async def _put_task_budget(
        self, workspace_id: uuid.UUID, user_id: str, repo: str, branch: str, limit_usd: float | None
    ) -> None:
        if limit_usd is None:
            await self._task_budgets.remove(workspace_id, user_id, repo, branch)
        else:
            await self._task_budgets.put(workspace_id, user_id, repo, branch, Decimal(str(limit_usd)))

    async def _task_budget_state(
        self, workspace_id: uuid.UUID, user_id: str, repo: str, branch: str, window: timedelta
    ) -> TaskBudgetState:
        now = datetime.now(UTC)
        filters = UsageFilters(start_date=now - window, end_date=now, user_id=[user_id])
        scope = UsageScope(workspaces={workspace_id})
        rows = await self._task_contexts.receipts(filters, scope, repo=repo, limit=_HISTORY_MAX_TASKS)
        # The branch's own spend is read apart: the capped list drops a cheap branch of a busy repository.
        totals = await self._task_contexts.receipt_totals(filters, scope, repo=repo, branch=branch)
        limit = await self._task_budgets.limit(workspace_id, user_id, repo, branch)
        state = _task_budget(rows, branch, limit)
        if totals is not None:
            state = state.model_copy(update={"spent_usd": float(quantize_cost(totals[0]))})
        return TaskBudgetState(repo=repo, branch=branch, **state.model_dump())

    async def expire_task_contexts(self, *, observed_before: datetime) -> int:
        async with self._uow:
            await self._task_budgets.delete_set_before(observed_before)
            return await self._task_contexts.delete_expired_sessions(observed_before)

    async def served_traffic(
        self, *, scope: UsageScope, since: datetime, api_key_ids: Collection[str] | None = None
    ) -> list[ServedTraffic]:
        async with self._uow:
            return await self._usage_logs.served_traffic(scope=scope, since=since, api_key_ids=api_key_ids)

    async def name_attempts(
        self,
        *,
        workspace_ids: Collection[uuid.UUID],
        names: Collection[str],
        since: datetime,
        scope: UsageScope,
        api_key_ids: Collection[str] | None = None,
    ) -> list[NameAttempts]:
        """The attempts made since ``since`` under these routing names, among the rows inside ``scope``."""
        async with self._uow:
            return await self._usage_logs.name_attempts(
                workspace_ids=workspace_ids, names=names, since=since, scope=scope, api_key_ids=api_key_ids
            )

    async def names_by_key(
        self, key_ids: Collection[str], *, workspace_ids: Collection[uuid.UUID], since: datetime
    ) -> list[KeyNameTraffic]:
        """The requests these keys sent since ``since``, by key and name sent, most first, in a block of its own."""
        async with self._uow:
            return await self._usage_logs.names_by_key(key_ids, workspace_ids=workspace_ids, since=since)

    async def offering_speed(
        self, *, workspace_ids: Collection[uuid.UUID], offerings: Collection[tuple[str, str, str]]
    ) -> dict[str, OfferingSpeed]:
        """How fast each offering answered these workspaces' requests lately, keyed by selector.

        ``offerings`` holds ``(selector, instance, model id)``. An offering with too
        few measured requests is absent.
        """
        async with self._uow:
            samples = await self._usage_logs.speed_samples(
                workspace_ids=workspace_ids,
                offerings=offerings,
                since=datetime.now(UTC) - SPEED_WINDOW,
                per_offering=SPEED_SAMPLE_CAP,
            )
        return speed_by_selector(samples, offerings)

    async def page(
        self,
        filters: UsageFilters,
        scope: UsageScope,
        *,
        skip: int,
        limit: int,
        sort: UsageSort = "timestamp",
        order: SortOrder = "desc",
    ) -> list[UsageEntry]:
        """The matching rows inside this scope, in the order asked for, each labeled with its user and key.

        Newest first by default. Any other order, and a substring search, read the
        window a summary does (:func:`list_window`), since either visits every row in it.

        The labels are read for the whole page at once rather than per row, and
        rather than left to the client: naming a page of rows must not cost a round
        trip each, nor oblige a dashboard to hold every user and every key in memory
        to label 100 rows. A row whose owner was deleted still comes back, with a
        null label.
        """
        filters = list_window(filters, sort=sort)
        labels = (
            UsageSortLabels(users=self._users.aliases_relation(), api_keys=self._keys.names_relation())
            if sort in ("user", "source")
            else None
        )
        # A sort or a word search visits every row of the window, so it waits its
        # turn at this worker's gate as the count beside it does; the newest page
        # is an index scan and does not.
        heavy = sort != "timestamp" or is_substring_search(filters.refine.q)
        async with self._heavy_read() if heavy else self._uow:
            filters = await self._searched(filters, scope)
            rows = await self._usage_logs.page(
                filters, scope, skip=skip, limit=limit, sort=sort, order=order, labels=labels
            )
            aliases = await self._users.aliases({row.user_id for row in rows if row.user_id is not None})
            names = await self._keys.key_names(
                {row.api_key_id for row in rows if row.api_key_id is not None}, workspace_ids=None
            )
        entries = []
        for row in rows:
            plan = read_routing_plan(row.routing_plan)
            entries.append(
                UsageEntry.from_model(
                    row,
                    plan=plan,
                    outcome=routing_outcome(row, plan),
                    user_alias=aliases.get(row.user_id) if row.user_id is not None else None,
                    api_key_name=names.get(row.api_key_id) if row.api_key_id is not None else None,
                )
            )
        return entries

    async def count(
        self,
        filters: UsageFilters,
        scope: UsageScope,
        *,
        imported_only: bool = False,
        sort: UsageSort = "timestamp",
    ) -> int:
        """How many rows match these filters inside this scope; with ``imported_only``, only imported rows.

        ``sort`` is the order the list beside it was read in, which bounds the
        window the same way, so the total is the total of its pages.
        """
        filters = list_window(filters, sort=sort)
        async with self._heavy_read():
            filters = await self._searched(filters, scope)
            return await self._usage_logs.count_matching(filters, scope, imported_only=imported_only)

    async def search_lines(
        self, workspace_id: uuid.UUID, attempt_ids: Collection[str]
    ) -> dict[str, tuple[SearchChargeLine, ...]]:
        async with self._uow:
            breakdowns = await self._usage_logs.pricing_breakdowns(workspace_id, attempt_ids)
        return {row_id: lines for row_id, breakdown in breakdowns.items() if (lines := search_charge_lines(breakdown))}

    async def request_settlement(self, request_id: str, *, api_key_id: str | None) -> RequestSettlement | None:
        """What one request settled at, or ``None`` until the row that settles it is written.

        With ``api_key_id`` only that key's rows count, so another key's request
        reads the same as one that does not exist. Absorbed rows and a vision
        side-call alone mean the row that settles the request has not been written
        yet.
        """
        async with self._uow:
            rows = await self._usage_logs.request_rows(request_id, api_key_id=api_key_id)
        if rows.served == 0 and rows.errors == 0 and rows.incomplete == 0:
            return None
        cost_usd = f"{quantize_cost(rows.cost):.6f}" if rows.priced_rows and rows.cost is not None else None
        # Only where every priced row recorded its tool part: a partial sum would understate it.
        tool_cost_known = cost_usd is not None and rows.tool_costed_rows == rows.priced_rows
        return RequestSettlement(
            request_id=request_id,
            status="error" if rows.errors else "incomplete" if rows.incomplete else "success",
            cost_usd=cost_usd,
            tool_cost_usd=(
                f"{quantize_cost(rows.tool_cost):.6f}" if tool_cost_known and rows.tool_cost is not None else None
            ),
            prompt_tokens=rows.prompt_tokens,
            completion_tokens=rows.completion_tokens,
            total_tokens=rows.total_tokens,
            row_count=rows.row_count,
        )

    async def cost_and_requests(self, filters: UsageFilters, scope: UsageScope) -> tuple[float, int]:
        """The spend and the request count over the matching rows, counting requests as every summary does."""
        async with self._uow:
            return await self._usage_logs.cost_and_requests(filters, scope)

    async def summary(
        self,
        filters: UsageFilters,
        scope: UsageScope,
        *,
        bucket: Bucket,
        dimensions: list[SummaryDimension] | None,
        group_by_tag: str | None = None,
        include_p95: bool = False,
        p95_by: BreakdownDimension | None = None,
        rank_by: BreakdownRankBy = "cost",
        rank_order: SortOrder = "desc",
        include_series: bool = True,
    ) -> UsageSummary:
        """Totals, the requested breakdowns and a zero-filled series over a bounded window.

        Each breakdown is its own ``GROUP BY`` pass, so ``dimensions`` names the
        ones to compute; ``None`` computes them all. ``include_p95`` adds the
        totals' 95th-percentile latency, which sorts the window's latencies, and
        ``p95_by`` each group's in that one breakdown. ``rank_by`` and
        ``rank_order`` pick which groups each breakdown keeps before its fold and
        list them in that order; ``p95`` reads every group's latency to rank them.
        """
        start, end = _utc_window(filters.start_date, filters.end_date)
        filters = replace(filters, start_date=start, end_date=end)
        # ``none`` is dropped rather than rejected: it exists only so a caller can send
        # an empty selection, and it never contributes a dimension of its own.
        requested = _ALL_SUMMARY_DIMENSIONS if dimensions is None else {d for d in dimensions if d != "none"}
        if rank_by == "p95" and len(requested & set(_SUMMARY_DIMENSIONS)) != 1:
            # Each breakdown ranked by p95 reads the latency of every group in the window.
            raise UsageP95RankError
        async with self._heavy_read():
            filters = await self._searched(filters, scope)
            totals = await self._usage_logs.totals(filters, scope)
            if include_p95:
                totals = totals.model_copy(
                    update={"p95_latency_ms": await self._usage_logs.p95_latency_ms(filters, scope)}
                )
            breakdowns = {
                name: await self._breakdown(
                    filters,
                    scope,
                    totals,
                    dimension=name,
                    limit=cap,
                    rank_by=rank_by,
                    rank_order=rank_order,
                    with_p95=p95_by == name,
                )
                for name, cap in _SUMMARY_DIMENSIONS.items()
                if name in requested
            }
            # The failure taxonomy is a GROUP BY pass like the others, so it answers to the
            # same selector rather than being charged to every caller: the tiles and the
            # timeline ask for no dimensions at all. No window reaches the cap (HTTP has
            # far fewer codes), so unlike the cost breakdowns there is no fold row.
            errors_by_status_code = (
                [
                    UsageErrorCodeRow(status_code=code, error_class=error_class_for(code), requests=requests)
                    for code, requests in await self._usage_logs.errors_by_status_code(
                        filters, scope, limit=_BREAKDOWN_TOP_N
                    )
                ]
                if _ERROR_TAXONOMY_DIMENSION in requested
                else []
            )
            by_tool = await self._usage_logs.tool_usage(filters, scope) if _TOOL_DIMENSION in requested else []
            by_tag = (
                _with_fold(
                    await self._usage_logs.groups(filters, scope, tag_key=group_by_tag, limit=_BREAKDOWN_TOP_N),
                    totals,
                )
                if group_by_tag
                else []
            )
            series = []
            if include_series:
                points = await self._usage_logs.series(filters, scope, bucket=bucket)
                # Zero-fill empty buckets so the chart is time-linear (GROUP BY drops gaps).
                series = dense_series(start, end, bucket, {point.bucket_start: point for point in points})
        return UsageSummary(
            start_date=start.isoformat(),
            end_date=end.isoformat(),
            bucket=bucket,
            totals=totals,
            by_model=breakdowns.get("model", []),
            by_user=breakdowns.get("user", []),
            by_api_key=breakdowns.get("api_key", []),
            by_source=breakdowns.get("source", []),
            by_source_label=breakdowns.get("source_label", []),
            by_endpoint=breakdowns.get("endpoint", []),
            by_provider=breakdowns.get("provider", []),
            by_channel=breakdowns.get("channel", []),
            by_policy=breakdowns.get("policy", []),
            by_workspace=breakdowns.get("workspace", []),
            by_tool=by_tool,
            by_tag=by_tag,
            errors_by_status_code=errors_by_status_code,
            series=series,
        )

    async def value_groups(
        self,
        filters: UsageFilters,
        scope: UsageScope,
        *,
        group_by: ValueGroupBy,
        search: str | None,
        skip: int,
        limit: int,
    ) -> UsageValueGroups:
        """A page of one column's values over a bounded window, busiest first, for a filter menu.

        A user is found by alias and a key by name as well as by id: the ids whose
        label contains ``search`` are read from the domains that own the labels,
        and each value listed is labeled the same way.
        """
        start, end = _utc_window(filters.start_date, filters.end_date)
        filters = replace(filters, start_date=start, end_date=end)
        term = (search or "").strip() or None
        async with self._heavy_read():
            filters = await self._searched(filters, scope)
            named: list[str] = []
            if term is not None and group_by == "user":
                named = await self._users_named(term, scope)
            elif term is not None and group_by == "api_key":
                named = await self._keys_named(term, scope)
            groups, total = await self._usage_logs.value_groups(
                filters, scope, group_by=group_by, search=term, named=named, skip=skip, limit=limit
            )
            keys = {group.key for group in groups if group.key is not None}
            labels: dict[str, str | None] = {}
            if group_by == "user":
                labels = await self._users.aliases(keys)
            elif group_by == "api_key":
                labels = await self._keys.key_names(keys, workspace_ids=None)
        return UsageValueGroups(
            start_date=start.isoformat(),
            end_date=end.isoformat(),
            group_by=group_by,
            groups=[
                group.model_copy(update={"label": labels.get(group.key)}) if group.key in labels else group
                for group in groups
            ],
            total=total,
        )

    async def log_groups(
        self,
        filters: UsageFilters,
        scope: UsageScope,
        *,
        group_by: LogGroupBy,
        order: LogGroupOrder,
        skip: int,
        limit: int,
    ) -> UsageLogGroups:
        """A page of the request log grouped by one column over a bounded window, each user and key named."""
        start, end = _utc_window(filters.start_date, filters.end_date)
        filters = replace(filters, start_date=start, end_date=end)
        async with self._heavy_read():
            filters = await self._searched(filters, scope)
            groups, total = await self._usage_logs.log_groups(
                filters, scope, group_by=group_by, order=order, skip=skip, limit=limit
            )
            keys = {group.key for group in groups if group.key is not None}
            labels: dict[str, str | None] = {}
            if group_by == "user":
                labels = await self._users.aliases(keys)
            elif group_by == "api_key":
                labels = await self._keys.key_names(keys, workspace_ids=None)
        return UsageLogGroups(
            start_date=start.isoformat(),
            end_date=end.isoformat(),
            group_by=group_by,
            order=order,
            groups=[
                group.model_copy(update={"label": labels.get(group.key)}) if group.key in labels else group
                for group in groups
            ],
            total=total,
        )

    async def grouped_series(
        self, filters: UsageFilters, scope: UsageScope, *, bucket: Bucket, group_by: SeriesGroupBy
    ) -> UsageGroupedSeries:
        """A series split by one dimension: the window's top groups by spend, the rest folded into one.

        The points are sparse, so it is the bucket grid that is bounded: an hourly
        bucket over the widest window would otherwise be ~8.8k buckets for each group.
        """
        start, end = _utc_window(filters.start_date, filters.end_date)
        filters = replace(filters, start_date=start, end_date=end)
        step = timedelta(hours=1) if bucket == "hour" else timedelta(days=1)
        if (end - start) / step > MAX_SERIES_POINTS:
            raise UsageSeriesTooLongError(MAX_SERIES_POINTS, bucket)
        dimension = _SERIES_DIMENSIONS[group_by]
        async with self._heavy_read():
            filters = await self._searched(filters, scope)
            totals = await self._usage_logs.totals(filters, scope)
            groups = await self._breakdown(filters, scope, totals, dimension=dimension, limit=SERIES_TOP_N)
            points = await self._usage_logs.grouped_series(
                filters,
                scope,
                bucket=bucket,
                dimension=dimension,
                named={group.key for group in groups if group.key is not None},
                keeps_null=any(group.key is None and not group.is_other for group in groups),
            )
        return UsageGroupedSeries(
            start_date=start.isoformat(),
            end_date=end.isoformat(),
            bucket=bucket,
            group_by=group_by,
            groups=groups,
            points=sorted(points, key=lambda point: point.bucket_start),
        )

    async def _breakdown(
        self,
        filters: UsageFilters,
        scope: UsageScope,
        totals: UsageTotals,
        *,
        dimension: str,
        limit: int,
        rank_by: BreakdownRankBy = "cost",
        rank_order: SortOrder = "desc",
        with_p95: bool = False,
    ) -> list[UsageGroupRow]:
        """One dimension's top groups, read on its own and labeled.

        ``with_p95`` reads each listed group's latency; ranking by ``p95`` reads
        every group's, since which groups make the cap depends on all of them.
        """
        if rank_by == "p95":
            every = await self._usage_logs.groups(filters, scope, dimension=dimension, limit=None)
            latencies = await self._usage_logs.p95_by_group(filters, scope, dimension=dimension, keys=None)
            rows = _ranked_by_p95(every, latencies, rank_order)[:limit]
        else:
            rows = await self._usage_logs.groups(
                filters, scope, dimension=dimension, limit=limit, rank_by=rank_by, rank_order=rank_order
            )
            if with_p95:
                latencies = await self._usage_logs.p95_by_group(
                    filters, scope, dimension=dimension, keys={row.key for row in rows}
                )
                rows = [row.model_copy(update={"p95_latency_ms": latencies.get(row.key)}) for row in rows]
        return await self._labeled(rows, totals, dimension=dimension)

    async def _labeled(self, rows: list[UsageGroupRow], totals: UsageTotals, *, dimension: str) -> list[UsageGroupRow]:
        """One dimension's top groups, labeled where the key is an opaque id, with the remainder folded.

        The user and key dimensions are labeled because their keys are ids:
        resolving the label here is what lets a client offer a user or key filter
        without holding those whole tables. A model is labeled and grouped with
        its other spellings (:func:`grouped_models`); a source or endpoint
        already reads as its own name.
        """
        if dimension == "model":
            return _with_fold(grouped_models(rows), totals)
        keys = {row.key for row in rows if row.key is not None}
        if dimension == "user":
            labels = await self._users.aliases(keys)
        elif dimension == "api_key":
            labels = await self._keys.key_names(keys, workspace_ids=None)
        else:
            labels = {}
        if labels:
            rows = [
                row.model_copy(update={"label": labels.get(row.key)}) if row.key is not None else row for row in rows
            ]
        return _with_fold(rows, totals)


def list_window(filters: UsageFilters, *, sort: UsageSort) -> UsageFilters:
    """``filters`` over the window a list, and its count, read.

    As asked, unless the read would otherwise visit every row in the log: a
    substring search, which no index serves, or any order but time, which sorts
    every row before it returns one. Those read the window a summary does.
    """
    if sort == "timestamp" and not is_substring_search(filters.refine.q):
        return filters
    start, end = _utc_window(filters.start_date, filters.end_date)
    return replace(filters, start_date=start, end_date=end)


def _ranked_by_p95(
    rows: list[UsageGroupRow], latencies: dict[str | None, int], order: SortOrder
) -> list[UsageGroupRow]:
    """Every group with its latency, slowest first (``asc``: fastest), a group with none last, ties by key."""
    measured = [row.model_copy(update={"p95_latency_ms": latencies.get(row.key)}) for row in rows]
    sign = 1 if order == "asc" else -1

    def rank(row: UsageGroupRow) -> tuple[int, int, int, str]:
        latency = row.p95_latency_ms
        return (latency is None, sign * (latency or 0), row.key is None, row.key or "")

    return sorted(measured, key=rank)


def _with_fold(rows: list[UsageGroupRow], totals: UsageTotals) -> list[UsageGroupRow]:
    """Append the groups past the cap as one synthesized ``other`` row, so a breakdown reconciles with the totals."""
    # request_count is an exact integer, so a positive residual is the reliable
    # signal that groups were folded; cost/tokens residuals follow from totals.
    residual_requests = totals.request_count - sum(row.requests for row in rows)
    if residual_requests <= 0:
        return rows
    billed_total = totals.billed_input_tokens + totals.billed_output_tokens
    return [
        *rows,
        UsageGroupRow(
            key=None,
            cost=totals.cost - sum(row.cost for row in rows),
            tokens=billed_total - sum(row.tokens for row in rows),
            requests=residual_requests,
            is_other=True,
            charged_cost=totals.charged_cost - sum(row.charged_cost for row in rows),
            error_count=totals.error_count - sum(row.error_count for row in rows),
        ),
    ]
