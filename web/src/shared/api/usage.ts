import {
  keepPreviousData,
  useIsFetching,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type {
  BreakdownDimension,
  BreakdownRankBy,
  InFlightResponse,
  LogGroupBy,
  LogGroupOrder,
  SummaryDimension,
  UsageBucket,
  UsageCount,
  UsageEntry,
  UsageFilters,
  UsageGroupBy,
  UsageGroupedSeries,
  UsageLogGroups,
  UsageSortKey,
  UsageSortOrder,
  UsageSummary,
  UsageValueGroups,
  ValueGroupBy,
} from "@/client"
import { ApiError, apiFetch, heavyReadSignal } from "@/shared/api/client"
import { useDeploymentOperator } from "@/shared/api/organizations"
import {
  LIVE_CLOCK,
  NO_RETRY,
  ORGANIZATION_SPEND_CEILINGS,
  TRACES,
  USAGE,
  workspaceMeta,
} from "@/shared/api/queryKeys"
import { isoAgo } from "@/shared/helpers/timeRange"

// ---------- activity / request log ----------

// Serialize the activity-log filters into query params, dropping empty values so
// the query key and the request URL stay stable across renders.
//
// Every field of UsageFilters has to appear here. The list, the row count, and the
// summary all go through this one function, so a field left out does not fail
// loudly: the page still shows its filter chip and the URL still carries the value,
// while the request goes out unfiltered and the table quietly shows everything.
function usageParams(filters: UsageFilters): URLSearchParams {
  const params = new URLSearchParams()
  // A multi-value filter goes on the wire as a repeated param (the analytics
  // endpoints match any of them); an empty array is no filter at all, not a
  // filter matching nothing.
  const appendAll = (key: string, value: string | string[] | undefined) => {
    const values = typeof value === "string" ? [value] : (value ?? [])
    values
      .filter((one) => one !== "")
      .forEach((one) => {
        params.append(key, one)
      })
  }
  if (filters.workspace_id) params.set("workspace_id", filters.workspace_id)
  if (filters.start_date) params.set("start_date", filters.start_date)
  if (filters.end_date) params.set("end_date", filters.end_date)
  if (filters.status) params.set("status", filters.status)
  if (filters.status_code) params.set("status_code", filters.status_code)
  appendAll("model", filters.model)
  if (filters.endpoint) params.set("endpoint", filters.endpoint)
  if (filters.provider) params.set("provider", filters.provider)
  appendAll("user_id", filters.user_id)
  appendAll("api_key_id", filters.api_key_id)
  if (filters.source) params.set("source", filters.source)
  if (filters.source_label) params.set("source_label", filters.source_label)
  if (filters.tool) params.set("tool", filters.tool)
  if (filters.priced !== undefined) params.set("priced", String(filters.priced))
  if (filters.counts_toward_budget !== undefined) {
    params.set("counts_toward_budget", String(filters.counts_toward_budget))
  }
  if (filters.deployment_paid !== undefined)
    params.set("deployment_paid", String(filters.deployment_paid))
  appendAll("exclude_model", filters.exclude_model)
  appendAll("exclude_user_id", filters.exclude_user_id)
  appendAll("exclude_api_key_id", filters.exclude_api_key_id)
  appendAll("exclude_source", filters.exclude_source)
  appendAll("exclude_status", filters.exclude_status)
  appendAll("policy_name", filters.policy_name)
  appendAll("exclude_policy_name", filters.exclude_policy_name)
  if (filters.routed !== undefined) params.set("routed", String(filters.routed))
  for (const key of ["tokens_gt", "cost_gt", "latency_ms_gt"] as const) {
    const value = filters[key]
    if (value !== undefined) params.set(key, String(value))
  }
  appendAll("statuses", filters.statuses)
  if (filters.include_absorbed !== undefined) {
    params.set("include_absorbed", String(filters.include_absorbed))
  }
  appendAll("channel", filters.channel)
  appendAll("is_null", filters.is_null)
  if (filters.q?.trim()) params.set("q", filters.q.trim())
  return params
}

/** The order the request log is read in; newest first unless a column says otherwise. */
export interface UsageSort {
  sort: UsageSortKey
  order: UsageSortOrder
}

export const NEWEST_FIRST: UsageSort = { sort: "timestamp", order: "desc" }

const sortParams = (params: URLSearchParams, sort: UsageSort) => {
  // The default is left off the wire, so the URL a default read sends is unchanged.
  if (sort.sort !== NEWEST_FIRST.sort || sort.order !== NEWEST_FIRST.order) {
    params.set("sort", sort.sort)
    params.set("order", sort.order)
  }
  return params
}

// One page of usage-log rows for the Activity viewer, newest first.
// Which of the two usage surfaces this caller may read.
//
// `/usage` is deployment-wide and refuses anyone who does not operate the
// deployment; `/organizations/me/usage` serves the same rows narrowed to the
// caller's own organization, and to the workspaces they belong to within it
// (otari#837). Both answer identical shapes, so every hook below differs only in
// the prefix it asks.
//
// Read off the organization context rather than `useDeploymentAdminAccess`,
// because the shell reads that context on every page anyway, so on all but the
// first paint the answer is already cached and no request goes to the wrong
// surface. `ready` covers the paint where it is not: an operator sent briefly to
// the scoped route would read their own organization's subset and quietly
// understate every total on screen, so the hooks wait rather than guess.
//
// **An errored context is ready, not still waiting.** Treating a failure as
// perpetual loading disables every usage hook for the session: the pages then
// issue no request at all and state that a gateway serving traffic has none.
// A failure takes the deployment-wide surface, as every operator gate does
// (`useDeploymentOperator`): the server refuses `/usage` to a non-operator, so
// the cost is a refusal the page reports, never a cross-tenant read.
//
// The base is part of every query key it feeds, so two callers on one browser
// can never read each other's cached rows.
//
// `"organization"` pins the narrow surface regardless of who is asking. It
// exists for the organization-wide reads (otari-ai#1963), whose question is
// "this organization", so for an operator the caller-derived scope would answer
// a different one: `/usage` reads every tenant on the deployment, and a page
// titled with the organization would silently overstate it. A pinned base needs
// no context answer to be known, so it is ready on first paint.
export type UsageScope = "caller" | "organization"

export function useUsageScope(scope: UsageScope = "caller"): {
  base: string
  isReady: boolean
  isDeploymentWide: boolean
} {
  const operator = useDeploymentOperator()
  const isDeploymentWide = scope === "caller" && operator.isOperator
  return {
    base: isDeploymentWide ? "/usage" : "/organizations/me/usage",
    isReady: scope === "organization" || operator.isSettled,
    isDeploymentWide,
  }
}

/**
 * What every usage aggregate the gateway runs a few at a time shares: no retry.
 * A busy refusal, a failed query or a read past its deadline would put the same
 * work back in the same queue, so a failed one waits for the page's refresh.
 * Each also passes `heavyReadSignal`, so a read nothing on screen wants is
 * abandoned and the gateway cancels it.
 */
const HEAVY_READ = NO_RETRY

// `placeholderData: keepPreviousData` keeps the current page on screen while the
// next loads, so paging does not flash empty.
export function useUsageLogs(
  filters: UsageFilters,
  page: number,
  pageSize: number,
  enabled = true,
  usageScope: UsageScope = "caller",
  {
    sort = NEWEST_FIRST,
    refetchInterval,
  }: { sort?: UsageSort; refetchInterval?: number | false } = {},
) {
  const scope = useUsageScope(usageScope)
  return useQuery({
    queryKey: [USAGE, "list", scope.base, filters, page, pageSize, sort],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: () => {
      const params = sortParams(usageParams(filters), sort)
      params.set("skip", String(page * pageSize))
      params.set("limit", String(pageSize))
      return apiFetch<UsageEntry[]>(`${scope.base}?${params.toString()}`)
    },
    enabled: enabled && scope.isReady,
    placeholderData: keepPreviousData,
    // The log is a snapshot an operator reads, not a feed. On a busy gateway rows
    // arrive faster than anyone can inspect them, so a page that refetched on its
    // own reshuffled the table out from under whoever was reading it. It refetches
    // only when asked: a mount, the refresh button, or a change of filters, window,
    // or page (all of which are in the key). Nothing here opts back into the
    // provider's refetch-on-focus default, which is already off (`provider.tsx`).
    // `useLiveUsageCount` is how the page still says that newer rows exist.
    // Live mode is the one opt-in, passed by the page while it follows new rows.
    staleTime: 10_000,
    refetchInterval,
  })
}

// Total rows matching the same filters, for the paginator's "N of M". A separate
// request so /v1/usage stays a bare array; run alongside the list.
//
// Deliberately as frozen as the log it counts (see `useUsageLogs`): the total
// describes the page on screen, so a total that moved on its own would disagree
// with the rows the operator can actually page through.
//
// `sort` is the list's order: any order but time bounds the window the way the
// list's does, so it is the one part of the order the total depends on.
export function useUsageCount(
  filters: UsageFilters,
  {
    sort = NEWEST_FIRST.sort,
    refetchInterval,
  }: { sort?: UsageSortKey; refetchInterval?: number | false } = {},
) {
  const scope = useUsageScope()
  return useQuery({
    queryKey: [USAGE, "count", scope.base, filters, sort],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: ({ signal }) => {
      const params = usageParams(filters)
      if (sort !== NEWEST_FIRST.sort) params.set("sort", sort)
      return apiFetch<UsageCount>(`${scope.base}/count?${params.toString()}`, {
        signal: heavyReadSignal(signal),
      })
    },
    enabled: scope.isReady,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    refetchInterval,
    ...HEAVY_READ,
  })
}

// How often the live row count re-reads. Slow, because nothing on screen moves
// when it changes: it only sizes the "N new" badge, which an operator glances at
// rather than watches. TanStack does not poll a backgrounded tab, so an idle
// dashboard costs nothing.
const NEW_ROW_POLL_MS = 15_000

// The same count as `useUsageCount`, polled, so a frozen page can say how far
// behind it has fallen without moving a single row.
//
// A separate cache entry rather than a `refetchInterval` on `useUsageCount`: the
// two readings serve opposite purposes (one is pinned to the rendered page, the
// other is deliberately ahead of it), and two observers of one query key cannot
// disagree about how fresh their data is. The duplicate `COUNT(*)` at mount is
// one indexed count, which is what makes polling it affordable in the first place.
export function useLiveUsageCount(filters: UsageFilters, enabled = true) {
  const scope = useUsageScope()
  return useQuery({
    queryKey: [USAGE, "count", "live", scope.base, filters],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: ({ signal }) =>
      apiFetch<UsageCount>(
        `${scope.base}/count?${usageParams(filters).toString()}`,
        { signal: heavyReadSignal(signal) },
      ),
    enabled: enabled && scope.isReady,
    refetchInterval: NEW_ROW_POLL_MS,
    staleTime: 0,
    // A failed count is not worth surfacing: it sits beside a refresh button that
    // fetches the real thing, and the next poll retries anyway.
    retry: false,
  })
}

// How often the in-flight list re-reads. Tight, because it is the only view of a
// request that has not settled yet and the reason to watch it is that something is
// taking a while. TanStack does not poll a backgrounded tab
// (`refetchIntervalInBackground` defaults to false), so an idle dashboard left open
// costs nothing.
const IN_FLIGHT_POLL_MS = 2_000

// Requests the gateway is serving right now, rendered as a live count beside the
// activity log's refresh control rather than as rows in it: the log is a frozen
// snapshot, and rows that reordered themselves every two seconds were the reason
// a busy gateway's activity page could not be read at all. The read takes no
// filters: a request in progress has no outcome, cost, or token count for the
// log's filters to match on, so it is reported gateway-wide.
//
// Never cached across mounts (`staleTime: 0`) and never kept as placeholder data:
// a stale in-flight list is worse than none, since it claims work is running that
// finished a minute ago.
// `enabled` is how the Activity page keeps a non-operator from polling a route
// that would refuse them every few seconds: this one endpoint stays
// deployment-wide, because its registry entries carry no workspace to scope by
// (see `usage.list_in_flight`).
export function useInFlightRequests(enabled = true) {
  return useQuery({
    queryKey: [USAGE, "in-flight"],
    queryFn: () => apiFetch<InFlightResponse>("/usage/in-flight"),
    enabled,
    refetchInterval: IN_FLIGHT_POLL_MS,
    staleTime: 0,
    // Retrying a 404 cannot help: a gateway that does not serve this endpoint
    // never will. Fail fast on it and add no rows rather than re-asking.
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 3,
  })
}

// How often the rolling failure count re-reads. A dropped-traffic signal is only
// useful if it moves while the operator watches it.
const FAILURE_COUNT_POLL_MS = 60_000

// Requests that failed within the last `windowSeconds`, as a live count. The
// window is resolved inside the query function, not in the key, for two reasons:
// the key stays stable (a "now"-derived key would mint a new cache entry on every
// render), and every refetch re-anchors, so a tab left open keeps reporting the
// last hour rather than quietly widening to the last hour and a half.
//
// Scoped to `source: "gateway"`: imported usage can carry status=error too (the
// external-events API accepts it), and an imported session's failures are not this
// gateway dropping traffic. Counting them would make the signal cry wolf.
export function useFailureCount(windowSeconds: number, enabled = true) {
  const scope = useUsageScope()
  return useQuery({
    queryKey: [USAGE, "count", "failures", scope.base, windowSeconds],
    queryFn: ({ signal }) => {
      const filters: UsageFilters = {
        status: "error",
        source: "gateway",
        start_date: isoAgo(windowSeconds),
      }
      return apiFetch<UsageCount>(
        `${scope.base}/count?${usageParams(filters).toString()}`,
        { signal: heavyReadSignal(signal) },
      )
    },
    enabled: enabled && scope.isReady,
    refetchInterval: FAILURE_COUNT_POLL_MS,
    refetchOnWindowFocus: true,
    staleTime: 0,
    // A failed count is not worth surfacing: it sits beside its own alarm, and
    // the next poll retries anyway.
    retry: false,
  })
}

// Unpriced usage moves at the pace of traffic to a model nobody priced, so a slow
// poll is enough for a banner that reports it.
const UNPRICED_USAGE_POLL_MS = 5 * 60_000

// Successful gateway requests within the last `windowSeconds` whose model usage
// had no price (the Activity page's "Unpriced" filter), with the models that
// served them. One bounded summary read: the totals, and the `model` breakdown
// only. `workspaceId` narrows it the way Activity narrows to the shell's
// selected workspace, so a count and the Activity rows it links to agree; ""
// is no workspace, which Activity reads as deployment-wide too. The window is
// resolved in the query function for the reasons `useFailureCount` gives.
export function useUnpricedUsage(
  windowSeconds: number,
  workspaceId: string,
  enabled = true,
) {
  const scope = useUsageScope()
  return useQuery({
    queryKey: [
      USAGE,
      "summary",
      "unpriced",
      scope.base,
      workspaceId,
      windowSeconds,
    ],
    meta: workspaceMeta(workspaceId),
    queryFn: ({ signal }) => {
      const params = usageParams({
        workspace_id: workspaceId || undefined,
        status: "success",
        source: "gateway",
        priced: false,
        start_date: isoAgo(windowSeconds),
      })
      params.set("bucket", "hour")
      params.append("dimensions", "model")
      return apiFetch<UsageSummary>(
        `${scope.base}/summary?${params.toString()}`,
        { signal: heavyReadSignal(signal) },
      )
    },
    enabled: enabled && scope.isReady,
    refetchInterval: UNPRICED_USAGE_POLL_MS,
    retry: false,
  })
}

// The rows of one or more request groups: every attempt a routed request made,
// which is what turns "attempt 1 of 2, failed" into "and here is what served it".
// A plan is capped at a handful of candidates and the activity table pages at a
// hundred rows, so this leaves an order of magnitude of headroom over the largest
// batch either caller can ask for. It is deliberately not a tight bound: nothing
// downstream detects truncation, so the limit has to be one no real page reaches.
const REQUEST_GROUP_PAGE_LIMIT = 1000

// Fetched as a batch (the endpoint takes a repeatable `request_group_id`) so a
// page of the activity log costs one lookup rather than one per row. The key
// sorts its ids so two callers asking for the same set share a cache entry.
export function useRequestGroups(groupIds: readonly string[]) {
  const ids = [...new Set(groupIds)].sort()
  const scope = useUsageScope()
  return useQuery({
    queryKey: [USAGE, "groups", scope.base, ids],
    queryFn: () => {
      const params = new URLSearchParams()
      ids.forEach((id) => {
        params.append("request_group_id", id)
      })
      params.set("limit", String(REQUEST_GROUP_PAGE_LIMIT))
      return apiFetch<UsageEntry[]>(`${scope.base}?${params.toString()}`)
    },
    enabled: ids.length > 0 && scope.isReady,
    placeholderData: keepPreviousData,
    // A group is immutable once its request finished, so the only reason to
    // refetch is a group that was still in flight when it was first read.
    staleTime: 30_000,
  })
}

// ---------- usage analytics summary ----------

// Pass this as `dimensions` to read only `totals` / `series`. Named rather than a
// bare `[]` at each call site so it is clear the omission is deliberate.
export const NO_BREAKDOWNS: SummaryDimension[] = []

// Aggregated spend/tokens/requests over a window. Shares the activity
// filter serialization and adds the time-series bucket. `enabled` lets a caller
// skip the request (e.g. the previous-period query when the range is unbounded,
// so there is nothing to compare against). staleTime is longer than the live
// Activity log's: an aggregate over days moves slowly and need not refetch on
// every focus.
//
// `dimensions` names the breakdowns to compute. Each one costs the server a
// separate GROUP BY over the window, and several callers here read only `totals`
// or `series` (tiles, timeline context, the previous-period comparison), so they
// pass `[]` and skip all of them. Omitting the argument keeps the server default
// (every breakdown).
//
// `includeP95` adds the totals' 95th-percentile latency, which costs the server a
// sort of the window's latencies, so only the request log's totals ask for it.
export function useUsageSummary(
  filters: UsageFilters,
  bucket: UsageBucket,
  dimensions?: SummaryDimension[],
  enabled = true,
  usageScope: UsageScope = "caller",
  {
    includeP95 = false,
    p95By,
    rank,
  }: {
    includeP95?: boolean
    /** Reads each group's p95 in this one breakdown, from the rows. */
    p95By?: BreakdownDimension
    /** What ranks each breakdown's groups, and so which make the top N. */
    rank?: { by: BreakdownRankBy; order: "asc" | "desc" }
  } = {},
) {
  const scope = useUsageScope(usageScope)
  // The server's default ranking reads as no ranking, so a default sort shares
  // its cache entry with every read that names none.
  const ranked =
    rank && (rank.by !== "cost" || rank.order !== "desc") ? rank : undefined
  return useQuery({
    queryKey: [
      USAGE,
      "summary",
      scope.base,
      filters,
      bucket,
      dimensions ?? "all",
      ...(includeP95 ? ["p95"] : []),
      ...(p95By ? [`p95:${p95By}`] : []),
      ...(ranked ? [`rank:${ranked.by}:${ranked.order}`] : []),
    ],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: ({ signal }) => {
      const params = usageParams(filters)
      params.set("bucket", bucket)
      if (includeP95) params.set("include_p95", "true")
      if (p95By) params.set("p95_by", p95By)
      if (ranked) {
        params.set("rank_by", ranked.by)
        params.set("rank_order", ranked.order)
      }
      // A repeated query param has no empty-list form, so an empty selection goes
      // on the wire as the server's `none` sentinel.
      if (dimensions) {
        const requested = dimensions.length > 0 ? dimensions : ["none"]
        requested.forEach((dimension) => {
          params.append("dimensions", dimension)
        })
      }
      return apiFetch<UsageSummary>(
        `${scope.base}/summary?${params.toString()}`,
        { signal: heavyReadSignal(signal) },
      )
    },
    enabled: enabled && scope.isReady,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    ...HEAVY_READ,
  })
}

/**
 * One column's values over the window, busiest first, for a column's filter
 * menu: searched and paged on the server, so a window with more values than
 * one page still reaches them all. `total` says how many there are in all.
 */
export function useUsageValueGroups(
  filters: UsageFilters,
  groupBy: ValueGroupBy,
  search: string,
  enabled = true,
  limit = 50,
) {
  const scope = useUsageScope("caller")
  return useQuery({
    queryKey: [USAGE, "groups", scope.base, filters, groupBy, search, limit],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: ({ signal }) => {
      const params = usageParams(filters)
      params.set("group_by", groupBy)
      params.set("limit", String(limit))
      if (search) params.set("search", search)
      return apiFetch<UsageValueGroups>(
        `${scope.base}/groups?${params.toString()}`,
        { signal: heavyReadSignal(signal) },
      )
    },
    enabled: enabled && scope.isReady,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    ...HEAVY_READ,
  })
}

/**
 * The request log collapsed to one row per value of a column, with what each
 * group's requests add up to, ranked by `order` and paged on the server.
 */
export function useUsageLogGroups(
  filters: UsageFilters,
  groupBy: LogGroupBy,
  {
    order = "recent",
    limit = 50,
    enabled = true,
    refetchInterval,
  }: {
    order?: LogGroupOrder
    limit?: number
    enabled?: boolean
    refetchInterval?: number | false
  } = {},
) {
  const scope = useUsageScope("caller")
  return useQuery({
    queryKey: [USAGE, "grouped", scope.base, filters, groupBy, order, limit],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: ({ signal }) => {
      const params = usageParams(filters)
      params.set("group_by", groupBy)
      params.set("order", order)
      params.set("limit", String(limit))
      return apiFetch<UsageLogGroups>(
        `${scope.base}/grouped?${params.toString()}`,
        { signal: heavyReadSignal(signal) },
      )
    },
    enabled: enabled && scope.isReady,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    refetchInterval,
    ...HEAVY_READ,
  })
}

/**
 * The newest rows of each of several filtered views, `limit` apiece, one read
 * per view: what a grouped log shows under each open group.
 */
export function useUsageLogPreviews(
  views: readonly UsageFilters[],
  limit: number,
  { refetchInterval }: { refetchInterval?: number | false } = {},
) {
  const scope = useUsageScope("caller")
  return useQueries({
    queries: views.map((filters) => ({
      queryKey: [USAGE, "list", scope.base, filters, 0, limit, NEWEST_FIRST],
      meta: workspaceMeta(filters.workspace_id),
      queryFn: () => {
        const params = sortParams(usageParams(filters), NEWEST_FIRST)
        params.set("limit", String(limit))
        return apiFetch<UsageEntry[]>(`${scope.base}?${params.toString()}`)
      },
      enabled: scope.isReady,
      placeholderData: keepPreviousData,
      staleTime: 10_000,
      refetchInterval,
    })),
  })
}

// A per-group time series for the stacked analytics chart (top groups by spend
// plus an "other" fold). Only fetched while a group-by dimension is active, so
// the ungrouped view costs nothing extra. Caching mirrors useUsageSummary.
export function useUsageGroupedSeries(
  filters: UsageFilters,
  bucket: UsageBucket,
  groupBy: UsageGroupBy | null,
  enabled = true,
  usageScope: UsageScope = "caller",
) {
  const scope = useUsageScope(usageScope)
  return useQuery({
    queryKey: [USAGE, "series", scope.base, filters, bucket, groupBy],
    meta: workspaceMeta(filters.workspace_id),
    queryFn: ({ signal }) => {
      const params = usageParams(filters)
      params.set("bucket", bucket)
      params.set("group_by", groupBy as string)
      return apiFetch<UsageGroupedSeries>(
        `${scope.base}/series?${params.toString()}`,
        { signal: heavyReadSignal(signal) },
      )
    },
    enabled: enabled && groupBy !== null && scope.isReady,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // A 404 among the failures is version skew (a gateway older than this
    // dashboard), and the page falls back to the ungrouped view with a notice.
    ...HEAVY_READ,
  })
}

/**
 * Requests the gateway refused since `start`, by person, or only `userId`'s
 * when one is named. The gateway records its own refusals with the status it
 * answered, and 403 is the one it gives an over-budget or blocked caller and a
 * model outside a key's allow-list.
 */
export function useRefusalsSince(
  start: string,
  workspaceId?: string,
  isEnabled = true,
  userId?: string,
) {
  const scope = useUsageScope("organization")
  return useQuery({
    queryKey: [
      USAGE,
      "refusals",
      scope.base,
      start,
      workspaceId ?? "",
      userId ?? "",
    ],
    queryFn: ({ signal }) =>
      apiFetch<UsageSummary>(
        `${scope.base}/summary?${new URLSearchParams({
          start_date: start,
          status_code: "403",
          bucket: "day",
          dimensions: "user",
          ...(workspaceId ? { workspace_id: workspaceId } : {}),
          ...(userId ? { user_id: userId } : {}),
        })}`,
        { signal: heavyReadSignal(signal) },
      ),
    enabled: scope.isReady && isEnabled,
    staleTime: 30_000,
    ...HEAVY_READ,
  })
}

/**
 * Each workspace's spend since `start`, by model, up to `end` where the window
 * has one. The summary has no workspace breakdown, so this asks once per
 * workspace: a handful, read in parallel.
 */
export function useWorkspaceSpendSummaries(
  workspaceIds: readonly string[],
  start: string,
  isEnabled: boolean,
  end = "",
) {
  const scope = useUsageScope("organization")
  return useQueries({
    queries: workspaceIds.map((workspaceId) => ({
      queryKey: [
        USAGE,
        "workspace-spend",
        scope.base,
        workspaceId,
        start,
        end,
        "model",
      ],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch<UsageSummary>(
          `${scope.base}/summary?${new URLSearchParams({
            workspace_id: workspaceId,
            start_date: start,
            ...(end ? { end_date: end } : {}),
            bucket: "day",
            dimensions: "model",
          })}`,
          { signal: heavyReadSignal(signal) },
        ),
      enabled: isEnabled && scope.isReady,
      staleTime: 30_000,
      ...HEAVY_READ,
    })),
  })
}

/**
 * One summary per workspace over the same filters, for a figure that has to
 * say which workspace it counted: Requests lists one workspace at a time, so a
 * count across all of them would link to a page that shows only part of it.
 * A handful of workspaces, read in parallel; answers come back in the order of
 * `workspaceIds`.
 */
export function useWorkspaceSummaries(
  workspaceIds: readonly string[],
  params: Record<string, string>,
  isEnabled = true,
) {
  const scope = useUsageScope("organization")
  return useQueries({
    queries: workspaceIds.map((workspaceId) => ({
      queryKey: [USAGE, "workspace-summary", scope.base, workspaceId, params],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch<UsageSummary>(
          `${scope.base}/summary?${new URLSearchParams({
            ...params,
            workspace_id: workspaceId,
          })}`,
          { signal: heavyReadSignal(signal) },
        ),
      enabled: isEnabled && scope.isReady,
      staleTime: 30_000,
      ...HEAVY_READ,
    })),
  })
}

/**
 * Requests the gateway refused with a 403 since `start` (up to `end`, where
 * one is given), newest first, for the people, keys or workspace named, or the
 * whole organization when none is. The usage log does not say which limit
 * refused a request.
 */
export function useRefusedUsage(
  subject: {
    userIds?: readonly string[]
    apiKeyIds?: readonly string[]
    workspaceId?: string
  },
  start: string,
  limit: number,
  isEnabled: boolean,
  end = "",
) {
  const scope = useUsageScope("organization")
  return useQuery({
    queryKey: [USAGE, "refused", scope.base, subject, start, end, limit],
    queryFn: () => {
      const params = new URLSearchParams({
        start_date: start,
        ...(end ? { end_date: end } : {}),
        status_code: "403",
        limit: String(limit),
      })
      for (const id of subject.userIds ?? []) params.append("user_id", id)
      for (const id of subject.apiKeyIds ?? []) params.append("api_key_id", id)
      if (subject.workspaceId) params.set("workspace_id", subject.workspaceId)
      return apiFetch<UsageEntry[]>(`${scope.base}?${params}`)
    },
    enabled: scope.isReady && isEnabled,
    staleTime: 30_000,
  })
}

/**
 * One spend-by-model summary since `start` (up to `end`, where the window has
 * one) per value of `param` (a person, a key or a provider), in parallel. A
 * null value asks nothing, so a caller passes only the rows it shows and can
 * ask about.
 */
export function useModelSummariesBy(
  param: "user_id" | "api_key_id" | "provider",
  values: readonly (string | null)[],
  start: string,
  {
    workspaceId,
    userId,
    end = "",
  }: { workspaceId: string; userId?: string; end?: string },
) {
  const scope = useUsageScope("organization")
  return useQueries({
    queries: values.map((value) => ({
      queryKey: [
        USAGE,
        "model-summary",
        scope.base,
        param,
        value,
        start,
        end,
        workspaceId,
        userId ?? null,
      ],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch<UsageSummary>(
          `${scope.base}/summary?${new URLSearchParams({
            start_date: start,
            ...(end ? { end_date: end } : {}),
            bucket: "day",
            dimensions: "model",
            [param]: value ?? "",
            ...(workspaceId ? { workspace_id: workspaceId } : {}),
            ...(userId ? { user_id: userId } : {}),
          })}`,
          { signal: heavyReadSignal(signal) },
        ),
      enabled: scope.isReady && value !== null,
      staleTime: 30_000,
      ...HEAVY_READ,
    })),
  })
}

/**
 * A reading of the clock that moves every `intervalMs` while `enabled`, for the
 * request log's live mode, whose window follows "now".
 *
 * A query rather than a timer, so it keeps the rules every poll here keeps: it
 * stops in a background tab and starts again on return, and it stops the
 * moment `enabled` turns off. It reads nothing from the server; the page
 * re-anchors its window when the reading moves, and the usage reads keyed on
 * that window follow.
 */
export function useLiveClock(enabled: boolean, intervalMs: number): number {
  const tick = useQuery({
    queryKey: [LIVE_CLOCK, intervalMs],
    queryFn: () => Promise.resolve(Date.now()),
    enabled,
    refetchInterval: intervalMs,
    staleTime: 0,
    gcTime: 0,
  })
  return tick.data ?? 0
}

/**
 * A page's Refresh over usage: reads usage, sessions and limits again, and
 * says whether any usage read is in flight. A press within the same minute
 * leaves a window's query key as it was, so a moved clock alone refetches
 * nothing.
 */
export function useRefreshUsageReads(): {
  refresh: () => void
  isFetching: boolean
} {
  const queryClient = useQueryClient()
  const isFetching = useIsFetching({ queryKey: [USAGE] }) > 0
  return {
    isFetching,
    refresh: () => {
      for (const key of [USAGE, TRACES, ORGANIZATION_SPEND_CEILINGS]) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
  }
}

/** Where a Playground request is recorded (`PLAYGROUND_USAGE_ENDPOINT`). */
const PLAYGROUND_ENDPOINT = "/v1/playground/chat/completions"
/** Usage this gateway served (`SERVED_HERE_SLUG`). */
const SERVED_HERE = "gateway"

function countPath(workspaceId: string | undefined, endpoint?: string): string {
  const params = new URLSearchParams({
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
    source: SERVED_HERE,
    status: "success",
  })
  if (endpoint) params.set("endpoint", endpoint)
  return `/organizations/me/usage/count?${params.toString()}`
}

/**
 * Whether any workspace the caller can read has served a request: every
 * workspace for an owner or admin, the caller's own for anyone else.
 *
 * Keyed by the selected workspace although the count spans them all, so each
 * workspace, and so each organization, decides on a read of its own rather
 * than on one taken before a request landed somewhere else.
 */
export function useOrganizationHasRequests(
  workspaceId: string | undefined,
  enabled: boolean,
): { hasRequests: boolean | undefined } {
  const query = useQuery({
    queryKey: [USAGE, "first-request", "organization", workspaceId],
    meta: workspaceMeta(workspaceId),
    queryFn: async () => {
      const [served, playground] = await Promise.all([
        apiFetch<UsageCount>(countPath(undefined)),
        apiFetch<UsageCount>(countPath(undefined, PLAYGROUND_ENDPOINT)),
      ])
      return served.total - playground.total > 0
    },
    enabled: enabled && workspaceId !== undefined,
    retry: false,
    staleTime: 60_000,
  })
  // A count that cannot be read is not taken to mean an organization that never
  // sent a request: the first run is offered only on a read that says so.
  return { hasRequests: query.isError ? true : query.data }
}
