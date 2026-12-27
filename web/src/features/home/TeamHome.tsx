import { Link, useNavigate } from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import {
  FiDollarSign,
  FiKey,
  FiLayers,
  FiList,
  FiMinusCircle,
  FiUsers,
} from "react-icons/fi"
import type { ApiKey, UsageSummary } from "@/client"
import { RefreshButton } from "@/design-system/actions/RefreshButton"
import {
  RowMenu,
  type RowMenuAction,
  RowMenuPlaceholder,
} from "@/design-system/actions/RowMenu"
import { DataTable, type DataTableColumn } from "@/design-system/data/DataTable"
import { EmptyMessage } from "@/design-system/feedback/EmptyMessage"
import { ErrorBanner } from "@/design-system/feedback/ErrorBanner"
import { useIsMobile } from "@/design-system/hooks/useIsMobile"
import { InlineList } from "@/design-system/layout/InlineList"
import { PageIntro } from "@/design-system/layout/PageIntro"
import { PageStack } from "@/design-system/layout/PageStack"
import { Section } from "@/design-system/layout/Section"
import { TableScrollFrame } from "@/design-system/layout/TableScrollFrame"
import { Sparkline } from "@/design-system/metrics/charts"
import { KpiCell } from "@/design-system/metrics/KpiCell"
import { KpiStrip } from "@/design-system/metrics/KpiStrip"
import { SpendMeter } from "@/design-system/metrics/SpendMeter"
import { TrendChip } from "@/design-system/metrics/TrendChip"
import { FilterSelect } from "@/design-system/navigation/FilterSelect"
import { Segmented } from "@/design-system/navigation/Segmented"
import { MemberAvatar } from "@/features/account/avatar/MemberAvatar"
import { breakdownCut } from "@/features/home/breakdownCut"
import {
  HOME_CUTS,
  type HomeCut,
  rowExclusion,
  rowFilter,
} from "@/features/home/breakdownCuts"
import { ceilingCounter, monthlyCap } from "@/features/home/budgetMonth"
import { busiestWorkspace } from "@/features/home/busiestWorkspace"
import { FigureLinks } from "@/features/home/FigureLinks"
import {
  expiryNote,
  failureSeverity,
  lastUsedLine,
  resetsLabel,
  spendSplit,
} from "@/features/home/homeFigures"
import {
  HOME_CHART_URL,
  HomeWindowPicker,
  homeWindow,
  labelFromRows,
} from "@/features/home/homeWindow"
import { canOpenInKeys } from "@/features/home/keyAccess"
import { MonthBudget } from "@/features/home/MonthBudget"
import { useHomeAccount } from "@/features/home/overlayHomeAccount"
import { hasProviderSlot, ProviderSlot } from "@/features/home/ProviderSlot"
import { RecentFailures } from "@/features/home/RecentFailures"
import { RowOpenLink } from "@/features/home/RowOpenLink"
import { ShareCell, SharePlaceholder } from "@/features/home/ShareCell"
import { ShareDialog } from "@/features/home/ShareDialog"
import { shareCardOf } from "@/features/home/shareCard"
import { TeamAttentionBand } from "@/features/home/TeamAttentionBand"
import { ToolsBreakdown } from "@/features/home/ToolsBreakdown"
import {
  UsageBreakdownChart,
  useBreakdownChart,
} from "@/features/home/UsageBreakdownChart"
import { metricFromUrl } from "@/features/home/usageChartModel"
import { useHomeRefresh } from "@/features/home/useHomeRefresh"
import { useSpendDetail } from "@/features/home/useSpendDetail"
import { workspaceSearch } from "@/features/observe/viewWorkspace"
import { personPeriodFromUrl } from "@/features/people/personPeriod"
import { ReceiptsBreakdown } from "@/features/receipts/ReceiptsBreakdown"
import { RouterSavingsTile } from "@/features/routerSavings/RouterSavingsTile"
import { limitDialogCopy } from "@/features/spend/limitCopy"
import {
  type AppliedLimit,
  type LimitTarget,
  limitLine,
  limitsOn,
  usedShare,
  wholePct,
} from "@/features/spend/limits"
import { paceOf } from "@/features/spend/pace"
import { paidSplitLine } from "@/features/spend/paidSplit"
import {
  comparedWith,
  DEFAULT_PERIOD,
  figureLabel,
  periodFromUrl,
  sessionsSearchFor,
  usageRange,
  windowOf,
  windowWords,
} from "@/features/spend/period"
import { SetLimitDialog } from "@/features/spend/SetLimitDialog"
import { usePageClock } from "@/features/spend/usePageClock"
import {
  isFoldRow,
  readState,
  type SpendRow,
  spendFigures,
  useSpend,
  useWorkspaceSpend,
} from "@/features/spend/useSpend"
import { WorkspaceDefaultLimit } from "@/features/spend/WorkspaceDefaultLimit"
import {
  BreakdownSortSelect,
  breakdownFigureColumns,
  breakdownSortProps,
  MODEL_P95_NOTE,
  NotChargedLine,
} from "@/features/usage/BreakdownColumns"
import { fittedColumns } from "@/features/usage/breakdownFit"
import {
  type BreakdownSort,
  sortFromUrl,
  sortRows,
  sortToUrl,
} from "@/features/usage/breakdownSort"
import {
  TopModelCell,
  TopModelPlaceholder,
} from "@/features/usage/TopModelCell"
import { billedTokenTotal, cacheSums } from "@/features/usage/usageTotals"
import { useTopModels } from "@/features/usage/useTopModels"
import { useKeys } from "@/shared/api/apiKeys"
import { apiFetch } from "@/shared/api/client"
import { useOrganizationMembers } from "@/shared/api/organizations"
import { useTraceCount } from "@/shared/api/traces"
import { useUsageScope } from "@/shared/api/usage"
import { useWorkspaces } from "@/shared/api/workspaces"
import {
  deltaFraction,
  formatNumber,
  formatPct,
  formatTokens,
  formatUsd,
  formatUsdHeadline,
} from "@/shared/helpers/format"
import type { DashboardSearch } from "@/shared/helpers/search"
import { useUrlState } from "@/shared/helpers/urlState"
import { useSelectedWorkspace } from "@/shared/hooks/SelectedWorkspace"
import { useSurfaces } from "@/shared/hooks/useDeployment"
import { useElementWidth } from "@/shared/hooks/useElementWidth"
import { rememberPeriod } from "./rememberedPeriod"

/** Rows shown before the rest folds behind "Show all". */
export const TOP_ROWS = 5

/** The cuts in the order the picker lists them; Workspaces only where there are several. */
const CUT_ORDER: HomeCut[] = [
  "people",
  "keys",
  "models",
  "providers",
  "sessions",
  "channels",
  "policies",
  "workspaces",
  "tools",
  "tasks",
]

/** The cuts whose rows have a limit to show. */
const LIMIT_CUTS: ReadonlySet<HomeCut> = new Set([
  "people",
  "keys",
  "workspaces",
])

/** The cuts whose rows are asked for their top model. */
const TOP_MODEL_CUTS: ReadonlySet<HomeCut> = new Set([
  "people",
  "keys",
  "providers",
  "workspaces",
])

const URL_DEFAULTS = {
  period: DEFAULT_PERIOD,
  by: "",
  workspace: "",
  sort: "",
  order: "",
  ...HOME_CHART_URL,
}

/** The limit figure's label, by how often the organization's limit resets. */
const LIMIT_LABELS: Record<string, string | undefined> = {
  "a day": "Of the daily limit",
  "a week": "Of the weekly limit",
  "a month": "Of the monthly limit",
}

/** Where a limit lands if its period keeps this pace (`paceOf`). */
function paceLine(limit: AppliedLimit, now: number): string {
  const line = `of ${formatUsdHeadline(limit.max)}`
  const pace = paceOf({
    spent: limit.spent,
    max: limit.max,
    periodStart: limit.ceiling.period_start,
    periodEnd: limit.ceiling.period_end,
    now,
  })
  return pace
    ? `${line}, on pace for ${formatUsd(pace.projected).replace(/\.\d+$/, "")}`
    : line
}

/** A roster member's row: the id their own page is at; "" for anyone else. */
function personIdOf(row: SpendRow): string {
  return row.isMember && row.id.startsWith("person:")
    ? row.id.slice("person:".length)
    : ""
}

/**
 * What a limit row says beyond the meter: when the limit starts over, and for
 * a key, when it expires (a warning within a week) and when it was last used.
 */
function LimitFacts({
  facts,
}: {
  facts: { text: string; tone?: "danger" | "warning" }[]
}) {
  if (facts.length === 0) return null
  return (
    <InlineList className="text-caption">
      {facts.map((fact) => (
        <span
          key={fact.text}
          className={
            fact.tone === "danger"
              ? "text-danger"
              : fact.tone === "warning"
                ? "text-warning"
                : undefined
          }
        >
          {fact.text}
        </span>
      ))}
    </InlineList>
  )
}

function LimitCell({
  row,
  now,
  workspaceId,
  workspaceName,
  apiKey,
}: {
  row: SpendRow
  now: number
  /** The workspace the page is filtered to, or "" for all of them. */
  workspaceId: string
  workspaceName: string
  /** The key a key row is, for its expiry and last use. */
  apiKey?: ApiKey
}) {
  if (row.limits.isUnknown) {
    return <span className="text-caption">Not loaded</span>
  }
  const limit = row.limits.binding
  const expiry = apiKey ? expiryNote(apiKey.expires_at, now) : undefined
  const keyFacts = [
    ...(expiry ? [expiry] : []),
    ...(apiKey ? [{ text: lastUsedLine(apiKey.last_used_at, now) }] : []),
  ]
  if (!limit) {
    const { manager } = row
    const isOutside =
      workspaceId !== "" &&
      row.isMember &&
      row.workspaceIds !== undefined &&
      !row.workspaceIds.includes(workspaceId)
    const isInherited =
      manager &&
      !row.limits.hasOtherLimit &&
      (workspaceId
        ? !manager.addedTo.includes(workspaceId)
        : manager.addedTo.length === 0)
    return (
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-muted">
          {isOutside
            ? `Not in ${workspaceName}`
            : isInherited
              ? `No personal limit: organization ${manager.role}`
              : "No limit"}
        </span>
        <LimitFacts facts={keyFacts} />
      </span>
    )
  }
  const more = row.limits.count - 1
  // Whether it is a person's own limit or on them in one workspace, then how
  // many others reach the row: the one shown is the closest to its cap.
  const note = [
    limit.origin ?? (row.id.startsWith("person:") ? "their own" : undefined),
    more > 0 ? `${more} more` : undefined,
  ]
    .filter(Boolean)
    .join(" · ")
  const resets = resetsLabel(limit.ceiling.period_end, now)
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <span className="text-mono-caption whitespace-nowrap text-foreground">
          {limitLine(limit)}
        </span>
        {note ? (
          <span className="text-caption whitespace-nowrap">{note}</span>
        ) : null}
      </span>
      <SpendMeter
        spent={limit.spent}
        allocated={limit.max}
        ariaLabel={`${row.name}: limit spent`}
        className="max-w-[16rem]"
      />
      <LimitFacts
        facts={[...(resets ? [{ text: resets }] : []), ...keyFacts]}
      />
    </div>
  )
}

// The Team budget cell always draws a graphic row, so every other cell holds
// one too: a cell without it stops sharing the strip's rows and its figure sits
// lower than its neighbors' until a sparkline arrives.
const GRAPHIC_SLOT = <span aria-hidden />

/**
 * Home for the people who run the organization: what the window cost against
 * the limit, and where it went, with the limit each person, key and workspace
 * works under on its own row.
 *
 * Each band answers one question.
 * - Needs attention (`TeamAttentionBand`): what an owner or admin has to act
 *   on now, each item with the link or dialog that fixes it.
 * - The figures: how much, against what limit, how many requests failed (or
 *   a figure the edition adds, `overlayHomeAccount.tsx`), and how much of the
 *   team is using it.
 * - Where it went: who or what spent it, and what stops each of them.
 * - Recent failures: the window's latest failed requests, each one press from
 *   its detail in Requests.
 */

export function TeamHome({
  notice,
}: {
  /** A band under the title, such as the first step on a fresh gateway. */
  notice?: ReactNode
}) {
  // One clock for the page's life, so its windows and query keys hold still.
  const [now, refreshClock] = usePageClock()
  const navigate = useNavigate()
  const { get, patch } = useUrlState(URL_DEFAULTS)
  const { select, selected } = useSelectedWorkspace()
  const workspaces = useWorkspaces()
  const account = useHomeAccount()
  const usageScope = useUsageScope("organization")
  const [editing, setEditing] = useState<LimitTarget>()
  const [isShowingAll, setShowingAll] = useState(false)
  const isMobile = useIsMobile()
  const [measureTable, tableWidth] = useElementWidth<HTMLDivElement>()
  // The list `useSpend` reads, so this asks nothing new.
  const keys = useKeys()
  const keyById = new Map((keys.data ?? []).map((key) => [key.id, key]))
  const { refresh, isFetching } = useHomeRefresh(refreshClock)

  const period = periodFromUrl(get("period"))
  const window = homeWindow(period, get("start"), get("end"), now)
  const workspaceId = get("workspace")
  const hasWorkspaces = (workspaces.data?.length ?? 0) > 1

  // A deployment that records no sessions serves no route to count them, and
  // has none to open or to break spend down by.
  const hasSurface = useSurfaces()
  // People says nothing about a person alone. Set once the reads below say so,
  // since the breakdown they ask for follows from the cut.
  const [isPeopleOut, setPeopleOut] = useState(false)
  const cuts = CUT_ORDER.filter(
    (one) =>
      (one !== "people" || !isPeopleOut) &&
      (one !== "workspaces" || hasWorkspaces) &&
      (one !== "sessions" || hasSurface("traces")) &&
      (one !== "tasks" || hasSurface("receipts")),
  ).map((one) => HOME_CUTS[one])
  // Alone in the organization, "who spent it" has one answer: lead with keys.
  // Read off the roster `useSpend` reads, so the breakdown it asks for is known
  // before it is called.
  const roster = useOrganizationMembers()
  const shownCut = breakdownCut({
    chosen: cuts.find((one) => one.value === get("by"))?.value,
    roster: readState(roster),
    isTeam:
      (roster.data ?? []).filter((member) => member.status === "active")
        .length > 1,
  })
  // Until there is one, the table under it is loading whichever it is.
  const cut =
    cuts.find((one) => one.value === shownCut) ??
    cuts.find((one) => one.value === "keys") ??
    cuts[0]
  const sort = sortFromUrl(get("sort"), get("order"))
  const onSort = (next: BreakdownSort) => {
    setShowingAll(false)
    patch(sortToUrl(next))
  }
  const spend = useSpend(window, {
    workspaceId: workspaceId || undefined,
    resetEndedAt: now,
    breakdown:
      shownCut !== undefined && cut.dimension
        ? { dimension: cut.dimension, sort }
        : undefined,
  })
  const members = spend.people.filter((row) => row.isMember)
  const isTeam = members.length > 1
  const isPeopleHeld =
    spend.reads.roster === "loading" ||
    (!isTeam && spend.reads.usage === "loading")
  const hasPeople =
    isTeam ||
    spend.reads.roster === "failed" ||
    spend.reads.usage === "failed" ||
    spend.hasOtherSpenders
  if (isPeopleOut === (hasPeople || isPeopleHeld)) setPeopleOut(!isPeopleOut)
  const offered = cuts.filter((one) => one.value !== "people" || hasPeople)
  const byWorkspace = useWorkspaceSpend(window, cut.value === "workspaces", now)
  // Over the page's own scope: a workspace it picked, or every one.
  const hasSessions = hasSurface("traces")
  const hasRequests = hasSurface("usage")
  const detail = useSpendDetail({ window, now, workspaceId })
  // Requests lists the shell's workspace: a link out of a figure points it at
  // the one the page picked, where it picked one.
  const pointShell = workspaceId ? () => select(workspaceId) : undefined
  // Across every workspace, a count has no one Requests page that lists it.
  const canOpenCounts = hasRequests && (workspaceId !== "" || !hasWorkspaces)
  const sessions = useTraceCount(
    { workspaceId, start: window.start, end: window.end || undefined, q: "" },
    hasSessions,
  )

  const total = spend.totals?.cost ?? 0
  // Charged and not charged get columns of their own once any is not charged.
  const hasNotCharged = spendSplit(total, detail.charged) !== undefined
  // A workspace's figures beyond its spend are the breakdown read's.
  const workspaceRows = byWorkspace.rows.map((row) => {
    const figures = row.filterKey
      ? spend.workspaceFigures.get(row.filterKey)
      : undefined
    return figures
      ? {
          ...row,
          charged: figures.charged_cost,
          failed: figures.error_count,
          p95: figures.p95_latency_ms ?? null,
        }
      : row
  })
  const cutRows: Record<HomeCut, SpendRow[]> = {
    people: spend.people,
    keys: spend.keys,
    models: spend.models,
    providers: spend.providers,
    sessions: spend.sessions,
    channels: spend.channels,
    policies: spend.policies,
    workspaces: workspaceRows,
    tools: [],
    tasks: [],
  }
  const rows = sortRows(cutRows[cut.value], sort, {
    figuresOf: spendFigures,
    nameOf: (row) => row.name,
    isLast: isFoldRow,
  })
  // The cuts the main read holds no rows for wait on the breakdown read.
  const isOwnRead =
    cut.value === "sessions" ||
    cut.value === "channels" ||
    cut.value === "policies"
  const isLoading =
    cut.value === "workspaces"
      ? byWorkspace.isLoading
      : spend.isLoading || (isOwnRead && spend.breakdown.isLoading)
  const isCutHeld = isPeopleHeld && cut.value === "people"
  // A workspace's own total is the whole organization's when none is picked.
  const tableTotal =
    cut.value === "workspaces"
      ? byWorkspace.rows.reduce((sum, row) => sum + row.cost, 0)
      : total
  // One unread row leaves every share unknown, not only its own.
  const isTotalKnown = !rows.some((row) => row.isUnread)
  const visible = isShowingAll ? rows : rows.slice(0, TOP_ROWS)
  const hidden = rows.length - visible.length
  const hasTopModel = TOP_MODEL_CUTS.has(cut.value)
  // People and keys are listed whether or not they spent, so once the roster
  // or the key list is in, the rows they make are known before the spend is.
  const knownRows =
    (cut.value === "people" && spend.reads.roster === "ready") ||
    (cut.value === "keys" && keys.data !== undefined)
      ? rows.length
      : undefined
  const loadingRows =
    knownRows === undefined
      ? TOP_ROWS
      : isShowingAll
        ? knownRows
        : Math.min(knownRows, TOP_ROWS)
  const topModels = useTopModels({
    rows: hasTopModel ? visible : [],
    cut:
      cut.value === "workspaces"
        ? "workspaces"
        : cut.value === "providers"
          ? "providers"
          : cut.value === "keys"
            ? "keys"
            : "people",
    window,
    workspaceId,
  })
  const pickCut = (next: string) => {
    setShowingAll(false)
    patch({ by: next })
  }
  const hasMarkSlot = cut.value === "providers" && hasProviderSlot(rows)
  // What a row opens: a workspace narrows this table, a provider opens its
  // requests, and anything else its sessions.
  const canOpenRows =
    cut.value === "workspaces" ||
    (cut.to === "/traces" ? hasSessions : hasRequests)

  /**
   * Sessions lists one workspace, so a row opens in the workspace its
   * sessions are in: the one filtered to, a key's own, or, for someone in
   * several, the one they spent the most in over this window.
   */
  const workspaceFor = async (row: SpendRow): Promise<string | undefined> => {
    if (workspaceId) return workspaceId
    // A model's or a provider's spend is in any workspace, so every one is a
    // candidate, as for an organization owner or admin, the ones they were
    // added to first; anyone else's or a key's are the ones they are in.
    const candidates = row.workspaceIds ?? [
      ...new Set([
        ...(row.manager?.addedTo ?? []),
        ...(workspaces.data ?? []).map((one) => one.id),
      ]),
    ]
    const filter = rowFilter(cut.value, row)
    if (candidates.length <= 1 || !filter) return candidates[0]
    const uses = await Promise.all(
      candidates.map((candidate) => {
        const params = new URLSearchParams({
          workspace_id: candidate,
          ...usageRange(window),
          bucket: "day",
          dimensions: "none",
          include_series: "false",
        })
        for (const [name, value] of Object.entries(filter)) {
          for (const one of typeof value === "string" ? [value] : value) {
            params.append(name, one)
          }
        }
        return apiFetch<UsageSummary>(`${usageScope.base}/summary?${params}`)
          .then(({ totals }) => ({
            cost: totals.cost,
            requests: totals.request_count,
          }))
          .catch(() => undefined)
      }),
    )
    // Nothing anywhere points to no workspace, so stay unless they were added
    // to one. With a read failed, what they used may be there, so stay.
    if (
      row.manager &&
      uses.every((use) => !use || (use.cost === 0 && use.requests === 0))
    ) {
      return uses.includes(undefined) ? undefined : row.manager.addedTo[0]
    }
    return busiestWorkspace(candidates, uses)
  }

  /** Where a row's link points: the destination `open` lands on. */
  const searchFor = (row: SpendRow): Record<string, string | string[]> =>
    cut.value === "workspaces"
      ? {
          period,
          workspace: row.filterKey ?? "",
          by: "people",
        }
      : { ...sessionsSearchFor(window), ...rowFilter(cut.value, row) }

  const open = async (
    row: SpendRow,
    to: "/traces" | "/requests" = cut.to === "/traces"
      ? "/traces"
      : "/requests",
  ) => {
    if (cut.value === "workspaces") {
      // A workspace opens as its own people, which is the next question.
      patch({ workspace: row.filterKey ?? "", by: "people" })
      return
    }
    const filter = rowFilter(cut.value, row)
    if (!filter) return
    const target = await workspaceFor(row)
    if (target) select(target)
    void navigate({ to, search: { ...sessionsSearchFor(window), ...filter } })
  }

  /** Requests without a row's value, over the page's scope. */
  const openWithout = (row: SpendRow) => {
    const exclusion = rowExclusion(cut.value, row)
    if (!exclusion) return
    pointShell?.()
    void navigate({
      to: "/requests",
      search: { ...sessionsSearchFor(window), ...exclusion },
    })
  }

  const menuFor = (row: SpendRow): RowMenuAction[] => {
    const actions: RowMenuAction[] = []
    const target = row.target
    if (target) {
      actions.push({
        id: "limit",
        label: target.own ? "Change spend limit…" : "Set spend limit…",
        hint: target.own
          ? limitLine(target.own)
          : cut.value === "people"
            ? "On everything they spend"
            : cut.value === "keys"
              ? "On this key alone"
              : "On everyone in it, together",
        icon: FiDollarSign,
        run: () => setEditing(target),
      })
    }
    if (cut.value === "workspaces") {
      actions.push({
        id: "open",
        label: "See its people",
        hint: "This table, filtered to that workspace",
        icon: FiUsers,
        run: () => void open(row),
      })
    } else if (rowFilter(cut.value, row) && canOpenRows) {
      const isSessions = cut.to === "/traces"
      actions.push({
        id: "open",
        label:
          cut.value === "people"
            ? "See their sessions"
            : isSessions
              ? "See its sessions"
              : "See its requests",
        hint: `What ran ${windowWords(window)}`,
        icon: FiLayers,
        run: () => void open(row),
      })
      if (isSessions && hasRequests) {
        actions.push({
          id: "requests",
          label:
            cut.value === "people" ? "See their requests" : "See its requests",
          hint: "Requests, only this",
          icon: FiList,
          run: () => void open(row, "/requests"),
        })
      }
    }
    if (canOpenCounts && rowExclusion(cut.value, row)) {
      actions.push({
        id: "without",
        label: "See requests without it",
        hint: "Requests, this left out",
        icon: FiMinusCircle,
        run: () => openWithout(row),
      })
    }
    // Only a key the caller's keys endpoint lists, which is every key for the
    // operator and their own and service keys for anyone else.
    if (cut.value === "keys" && canOpenInKeys(row.filterKey, keys.data ?? [])) {
      actions.push({
        id: "keys",
        label: "Open in API keys",
        hint: "Disable, edit or regenerate it",
        icon: FiKey,
        run: () => {
          const home = row.workspaceIds?.[0]
          if (home) select(home)
          // Not the caller's own list, which the page opens on.
          void navigate({ to: "/keys", search: { scope: "all" } })
        },
      })
    }
    return actions
  }

  /** What a row ran, named on the row, or nothing for a row that is no one spender. */
  const openLink = (row: SpendRow) =>
    canOpenRows &&
    (cut.value === "workspaces" ? row.filterKey : rowFilter(cut.value, row)) ? (
      <span className="flex">
        <RowOpenLink
          to={cut.to}
          search={searchFor(row)}
          label={
            cut.value === "workspaces"
              ? "People"
              : cut.to === "/requests"
                ? "Requests"
                : "Sessions"
          }
          subject={row.name}
          onOpen={() => void open(row)}
          isCompact={!isMobile}
        />
      </span>
    ) : null

  const scopeName = workspaceId
    ? (workspaces.data?.find((one) => one.id === workspaceId)?.name ??
      "this workspace")
    : "all workspaces"

  const columns: DataTableColumn<SpendRow>[] = [
    {
      id: "name",
      // Unnamed until the roster says which cut this is.
      header: shownCut === undefined ? "" : cut.noun,
      isRowHeader: true,
      cell: (row) => (
        <span
          className={`flex min-w-0 items-center gap-3 md:max-w-[13rem] ${cut.value === "models" ? "xl:max-w-[24rem]" : ""}`}
        >
          {cut.value === "people" ? (
            <MemberAvatar userId={row.avatarUserId} face={row.avatarFace} />
          ) : hasMarkSlot ? (
            <ProviderSlot row={row} />
          ) : null}
          <span className="flex min-w-0 flex-col">
            {/* A model is told apart by its whole name, so a long id wraps,
                to two lines; the title holds every id it ran as. A person's
                name opens their page. */}
            {personIdOf(row) ? (
              <Link
                to="/people/$personId"
                params={{ personId: personIdOf(row) }}
                search={{ period: personPeriodFromUrl(period) }}
                className="truncate text-foreground underline underline-offset-4 hover:text-link max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
              >
                {row.name}
              </Link>
            ) : (
              <span
                className={`text-foreground ${cut.value === "models" ? "line-clamp-2 [overflow-wrap:anywhere]" : "truncate"}`}
                title={row.spellings?.join("\n")}
              >
                {row.name}
              </span>
            )}
            {row.detail && cut.value !== "people" ? (
              <span className="truncate text-caption">{row.detail}</span>
            ) : null}
            {/* Under the name on a desk, where the trailing lane can be
                scrolled out of view; beside the card's title on a phone. */}
            {isMobile ? null : openLink(row)}
          </span>
        </span>
      ),
    },
    {
      id: "cost",
      header: "Spent",
      align: "end",
      allowsSorting: true,
      cell: (row) => (
        <span className="flex flex-col items-end">
          <span className="text-mono-caption whitespace-nowrap text-foreground">
            {row.isUnread || row.isFolded ? "—" : formatUsd(row.cost)}
            {(isMobile || !fit.has("share")) &&
            isTotalKnown &&
            !row.isFolded &&
            tableTotal > 0 ? (
              <span className="text-muted">
                {" · "}
                {wholePct(row.cost / tableTotal)}
              </span>
            ) : null}
          </span>
          {hasNotCharged &&
          !isMobile &&
          !fit.has("charged") &&
          !fit.has("not_charged") ? (
            <NotChargedLine figures={spendFigures(row)} />
          ) : null}
        </span>
      ),
    },
    ...breakdownFigureColumns<SpendRow>({
      figuresOf: spendFigures,
      hasNotCharged,
      isP95Loading: spend.breakdown.isLoading,
      p95Note: cut.value === "models" ? MODEL_P95_NOTE : undefined,
    }),
    ...(hasTopModel
      ? ([
          {
            id: "model",
            header: "Top model",
            placeholder: <TopModelPlaceholder isInline={isMobile} />,
            cell: (row) => (
              <TopModelCell
                state={topModels.get(row.id)}
                rowCost={row.cost}
                isInline={isMobile}
              />
            ),
          },
        ] satisfies DataTableColumn<SpendRow>[])
      : []),
    ...(isMobile
      ? []
      : ([
          {
            id: "share",
            header: "Share",
            placeholder: <SharePlaceholder />,
            cell: (row) => (
              <ShareCell
                share={
                  isTotalKnown && !row.isFolded && tableTotal > 0
                    ? row.cost / tableTotal
                    : undefined
                }
              />
            ),
          },
        ] satisfies DataTableColumn<SpendRow>[])),
    // A provider's limit is set on a stored key, not on the name a request
    // records, so no row here has one to show.
    ...(LIMIT_CUTS.has(cut.value)
      ? ([
          {
            id: "limit",
            header: "Limit",
            cell: (row) => (
              <LimitCell
                row={row}
                now={now}
                apiKey={
                  cut.value === "keys" && row.filterKey
                    ? keyById.get(row.filterKey)
                    : undefined
                }
                workspaceId={workspaceId}
                workspaceName={scopeName}
              />
            ),
          },
        ] satisfies DataTableColumn<SpendRow>[])
      : []),
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "end",
      placeholder: <RowMenuPlaceholder />,
      cell: (row) => (
        <span className="inline-flex items-center justify-end gap-3">
          {isMobile ? openLink(row) : null}
          <RowMenu label={`Actions for ${row.name}`} actions={menuFor(row)} />
        </span>
      ),
    },
  ]

  // The lanes that fit the table's width, so it does not scroll sideways.
  const fit = fittedColumns(
    columns.map((column) => column.id),
    isMobile ? undefined : tableWidth,
    { keep: sort.key },
  )
  const fittedTable = columns.filter((column) => fit.has(column.id))
  // A sort whose lane gave way is still offered, from the phone's sort select.
  const hasDroppedSort = columns.some(
    (column) => column.allowsSorting && !fit.has(column.id),
  )

  const organization = spend.organization.limits.binding
  const orgTarget = spend.organization.target
  const limitsRead = spend.reads.limits
  const delta = deltaFraction(total, spend.previousCost)
  // The people of the scope the figures cover: a picked workspace's members,
  // or the whole organization's.
  const inScope = workspaceId
    ? members.filter((row) => row.workspaceIds?.includes(workspaceId) ?? true)
    : members
  const active = inScope.filter((row) => row.cost > 0).length
  const isActiveKnown =
    spend.reads.roster === "ready" && spend.reads.usage === "ready"
  // A figure with no read behind it: still coming, or not coming.
  const unreadLine =
    spend.reads.usage === "failed" ? "Could not load" : "Loading"
  const isTableFailed =
    cut.value === "workspaces"
      ? workspaces.isError && workspaces.data === undefined
      : spend.reads.usage === "failed"
  const errorRate = spend.totals?.request_count
    ? spend.totals.error_count / spend.totals.request_count
    : 0
  const sessionCount = sessions.data?.count
  const cacheTotals = cacheSums(spend.series)
  // One takes the place of Failures and a second the team budget's, so the
  // strip always holds five.
  const accountTiles = account.tiles.slice(0, 2)
  const isReading = !spend.totals && spend.reads.usage === "loading"
  const split = spendSplit(total, detail.charged)
  // Charged and not charged lead, and stay whole: they reconcile Spent with
  // the person page's Charged. Today's spend only where nothing else is said.
  const spentFacts = split
    ? [
        `${formatUsd(split.charged)} charged`,
        `+${formatUsd(split.notCharged)} not charged`,
      ]
    : detail.today !== undefined
      ? [`${formatUsd(detail.today)} today`]
      : []
  const failed = spend.totals?.error_count ?? 0
  const windowSearch: DashboardSearch = sessionsSearchFor(window)
  const metric = metricFromUrl(get("chart"))
  const isIncludingNotCharged = get("charged") !== "only"
  const chartView = useBreakdownChart({
    window,
    colorWindow: windowOf(period, now),
    now,
    workspaceId,
    groupBy: shownCut === undefined ? undefined : cut.groupBy,
    labelOf: labelFromRows(rows),
    metric,
    isIncludingNotCharged,
    totals: spend.series,
  })
  // The budget the month is read against: the picked workspace's own, or the
  // organization's, where it resets with the calendar month.
  const scopeLimit = workspaceId
    ? limitsOn(spend.ceilings, "workspace", workspaceId).own
    : organization
  const monthCap = monthlyCap(scopeLimit)
  const monthBudget =
    monthCap !== undefined && scopeLimit
      ? {
          cap: monthCap,
          ...ceilingCounter(scopeLimit.ceiling, now),
        }
      : undefined
  const budgetName = workspaceId ? "Workspace budget" : "Team budget"
  const noBudgetFact =
    limitsRead !== "ready"
      ? ""
      : scopeLimit
        ? `${budgetName.toLowerCase()} is ${formatUsd(scopeLimit.max)}${scopeLimit.per ? ` ${scopeLimit.per}` : ""}`
        : `no monthly ${budgetName.toLowerCase()}`

  return (
    <PageStack>
      <PageIntro
        title="Activity"
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <RefreshButton
              onRefresh={refresh}
              isFetching={isFetching}
              updatedAt={now}
            />
            <ShareDialog
              isReady={spend.totals !== undefined && !chartView.isLoading}
              startIso={window.start}
              endIso={window.end || new Date(now).toISOString()}
              card={shareCardOf({
                scope: workspaceId ? scopeName : "All workspaces",
                window,
                chart: chartView.chart,
                metric,
                cutLabel: cut.plural,
                figures: [
                  {
                    label: figureLabel("Spent", window),
                    value: spend.totals ? formatUsd(total) : "—",
                    subline: spentFacts[0],
                  },
                  {
                    label: organization
                      ? (LIMIT_LABELS[organization.per] ?? "Of the team budget")
                      : "Team budget",
                    value: organization
                      ? wholePct(usedShare(organization))
                      : "None",
                    subline: organization
                      ? paceLine(organization, now)
                      : undefined,
                  },
                  {
                    label: figureLabel("Failures", window),
                    value: spend.totals ? formatPct(errorRate) : "—",
                    subline: `${formatNumber(failed)} failed`,
                  },
                  {
                    label: figureLabel("Tokens", window),
                    value: spend.totals
                      ? formatTokens(billedTokenTotal(spend.totals) ?? 0)
                      : "—",
                    subline: spend.totals
                      ? `${formatNumber(spend.totals.request_count)} requests`
                      : undefined,
                  },
                  {
                    label: "People active",
                    value: isActiveKnown
                      ? `${active} of ${Math.max(inScope.length, 1)}`
                      : "—",
                  },
                ],
              })}
            />
            <HomeWindowPicker
              period={period}
              window={window}
              onPeriod={(next) => {
                refreshClock()
                rememberPeriod(next)
                patch({ period: next, start: "", end: "" })
              }}
              onClearSpan={() => patch({ start: "", end: "" })}
            />
            {hasWorkspaces ? (
              <FilterSelect
                ariaLabel="Workspace"
                value={workspaceId}
                onChange={(next) => patch({ workspace: next })}
                options={[
                  { value: "", label: "All workspaces" },
                  ...(workspaces.data ?? []).map((one) => ({
                    value: one.id,
                    label: one.name,
                  })),
                ]}
              />
            ) : null}
          </div>
        }
      />
      {notice}
      <ErrorBanner
        error={
          spend.error ??
          spend.breakdown.error ??
          (cut.value === "workspaces" ? byWorkspace.error : undefined) ??
          (isTeam ? workspaces.error : undefined)
        }
      />
      <TeamAttentionBand spend={spend} now={now} onSetLimit={setEditing} />
      <Section>
        <KpiStrip isEmpty={false} columns={5}>
          <KpiCell
            label={figureLabel("Spent", window)}
            value={spend.totals ? formatUsd(total) : "—"}
            isLoading={isReading}
            delta={
              delta !== null ? (
                <TrendChip
                  fraction={delta}
                  polarity="neutral"
                  caption={comparedWith(window)}
                />
              ) : undefined
            }
            subline={
              !spend.totals
                ? unreadLine
                : paidSplitLine(spend.totals) ||
                  (spentFacts.length > 0
                    ? spentFacts
                    : delta === null
                      ? `${formatNumber(spend.totals.request_count)} requests`
                      : undefined)
            }
            graphic={
              spend.series.length > 1 ? (
                <Sparkline
                  values={spend.series.map((point) => point.cost)}
                  ariaLabel={`Spend per ${window.bucket} over the window`}
                  height={40}
                />
              ) : (
                GRAPHIC_SLOT
              )
            }
          />
          {accountTiles.length < 2 ? (
            <KpiCell
              label={
                organization
                  ? (LIMIT_LABELS[organization.per] ?? "Of the team budget")
                  : "Team budget"
              }
              value={
                organization
                  ? wholePct(usedShare(organization))
                  : limitsRead === "ready"
                    ? "None"
                    : "—"
              }
              subline={
                organization
                  ? paceLine(organization, now)
                  : limitsRead === "ready"
                    ? "No team budget is set"
                    : limitsRead === "loading"
                      ? "Loading"
                      : "Could not load"
              }
              graphic={
                <span className="flex w-full flex-col gap-2">
                  {organization ? (
                    <SpendMeter
                      spent={organization.spent}
                      allocated={organization.max}
                      ariaLabel="Team budget spent"
                    />
                  ) : null}
                  {orgTarget ? (
                    <button
                      type="button"
                      onClick={() => setEditing(orgTarget)}
                      className="self-start text-xs text-link underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
                    >
                      {organization
                        ? "Change spend limit"
                        : "Set a team budget"}
                    </button>
                  ) : null}
                </span>
              }
            />
          ) : null}
          {accountTiles.length > 0 ? (
            accountTiles.map((tile) => (
              <KpiCell
                key={tile.label}
                label={tile.label}
                value={tile.value}
                severity={tile.severity}
                subline={tile.subline}
                graphic={tile.graphic ?? GRAPHIC_SLOT}
              />
            ))
          ) : (
            <KpiCell
              label={figureLabel("Failures", window)}
              value={spend.totals ? formatPct(errorRate) : "—"}
              isLoading={isReading}
              severity={
                spend.totals
                  ? failureSeverity(failed, spend.totals.request_count)
                  : undefined
              }
              subline={
                spend.totals ? (
                  <FigureLinks
                    links={[
                      {
                        text: `${formatNumber(failed)} failed`,
                        search: { ...windowSearch, status: "error" },
                        isShown: canOpenCounts,
                      },
                      {
                        text: `${formatNumber(detail.unpriced ?? 0)} unpriced`,
                        search: {
                          ...windowSearch,
                          status: "success",
                          priced: "false",
                        },
                        isShown: canOpenCounts && (detail.unpriced ?? 0) > 0,
                      },
                    ]}
                    fallback={`${formatNumber(failed)} failed`}
                    onOpen={pointShell}
                  />
                ) : (
                  unreadLine
                )
              }
              graphic={GRAPHIC_SLOT}
            />
          )}
          <KpiCell
            label={figureLabel("Tokens", window)}
            value={
              spend.totals
                ? formatTokens(billedTokenTotal(spend.totals) ?? 0)
                : "—"
            }
            isLoading={isReading}
            subline={
              !spend.totals
                ? unreadLine
                : cacheTotals.input > 0
                  ? // The split took the request count off the Spent tile.
                    `${paidSplitLine(spend.totals) ? `${formatNumber(spend.totals.request_count)} requests · ` : ""}${formatPct(cacheTotals.read / cacheTotals.input)} of input from cache`
                  : `${formatNumber(spend.totals.request_count)} requests`
            }
            graphic={
              spend.series.length > 1 ? (
                <Sparkline
                  values={spend.series.map(
                    (point) => point.input_tokens + point.output_tokens,
                  )}
                  ariaLabel={`Billed tokens per ${window.bucket} over the window`}
                  height={40}
                />
              ) : (
                GRAPHIC_SLOT
              )
            }
          />
          <KpiCell
            label="People active"
            value={
              isActiveKnown
                ? `${active} of ${Math.max(inScope.length, 1)}`
                : "—"
            }
            subline={
              sessionCount === undefined
                ? `in ${scopeName}`
                : `${formatNumber(sessionCount)} ${sessionCount === 1 ? "session" : "sessions"} ${windowWords(window)}`
            }
            graphic={
              hasSessions ? (
                <Link
                  to="/traces"
                  search={{
                    ...sessionsSearchFor(window),
                    ...workspaceSearch(workspaceId),
                  }}
                  className="self-start text-xs text-link underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
                >
                  See the sessions
                </Link>
              ) : (
                GRAPHIC_SLOT
              )
            }
          />
        </KpiStrip>
      </Section>
      <MonthBudget
        monthKey={get("month")}
        onMonth={(next) => patch({ month: next })}
        now={now}
        workspaceId={workspaceId}
        budget={monthBudget}
        capLabel={budgetName}
        noBudgetFact={noBudgetFact}
      />
      <RouterSavingsTile window={window} workspaceId={workspaceId} />
      <Section aria-label="Where it went">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <h2 className="text-title">Where it went</h2>
            {/* A segmented track holds five choices at most, and a phone
              fits three at a larger text size. */}
            {offered.length > (isMobile ? 3 : 5) ? (
              <FilterSelect
                ariaLabel="Break down by"
                value={cut.value}
                onChange={pickCut}
                options={isCutHeld ? cuts : offered}
              />
            ) : (
              <Segmented
                label="Break down by"
                size="md"
                options={offered}
                value={isCutHeld ? "" : (shownCut ?? "")}
                onChange={pickCut}
              />
            )}
            {(isMobile || hasDroppedSort) &&
            cut.dimension &&
            shownCut !== undefined ? (
              <BreakdownSortSelect
                sort={sort}
                onSort={onSort}
                hasNotCharged={hasNotCharged}
              />
            ) : null}
          </div>
        </div>
        {shownCut !== undefined && cut.groupBy ? (
          <UsageBreakdownChart
            view={chartView}
            window={window}
            cutLabel={cut.plural}
            metric={metric}
            onMetric={(next) => patch({ chart: next === "cost" ? "" : next })}
            isIncludingNotCharged={isIncludingNotCharged}
            onIncludeNotCharged={(next) =>
              patch({ charged: next ? "" : "only" })
            }
            hasNotCharged={split !== undefined}
            onSelectSpan={(span) => patch(span)}
          />
        ) : null}
        {isTeam && cut.value === "people" ? (
          <WorkspaceDefaultLimit
            key={workspaceId}
            workspaces={(workspaces.data ?? []).filter(
              (one) => !workspaceId || one.id === workspaceId,
            )}
          />
        ) : null}
        {cut.value === "tools" ? (
          <ToolsBreakdown
            window={window}
            workspaceId={workspaceId}
            canOpen={canOpenCounts}
            onOpen={
              pointShell
                ? (tool) => {
                    pointShell()
                    void navigate({
                      to: "/requests",
                      search: { ...sessionsSearchFor(window), tool },
                    })
                  }
                : undefined
            }
            emptyText="No gateway tool ran in this window."
          />
        ) : cut.value === "tasks" ? (
          <ReceiptsBreakdown
            filters={{
              ...usageRange(window),
              workspace_id: workspaceId || undefined,
            }}
            windowWords={windowWords(window)}
          />
        ) : (
          <div ref={measureTable}>
            <TableScrollFrame className="otari-breakdown otari-spend-table flex flex-col gap-2">
              {/* Loading in the fallback cut's shape until the roster says which
                  cut leads. */}
              <DataTable
                key={cut.value}
                ariaLabel={`Spend by ${cut.label.toLowerCase()}`}
                columns={fittedTable}
                rows={
                  isLoading || isCutHeld || shownCut === undefined
                    ? []
                    : visible
                }
                getRowKey={(row) => row.id}
                isLoading={isLoading || isCutHeld || shownCut === undefined}
                loadingRows={loadingRows}
                {...breakdownSortProps(sort, onSort)}
                emptyContent={
                  <EmptyMessage>
                    {isTableFailed
                      ? "Could not load"
                      : period === "6m"
                        ? "Nothing was spent in this window."
                        : "Nothing was spent in this window. Pick a longer one above."}
                  </EmptyMessage>
                }
                mobileLayout="cards"
              />
            </TableScrollFrame>
          </div>
        )}
        {!isLoading && !isCutHeld && hidden > 0 ? (
          <button
            type="button"
            onClick={() => setShowingAll(true)}
            className="self-start text-sm text-link underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
          >
            Show all {rows.length} {cut.plural}
          </button>
        ) : null}
        {isTeam || spend.isLoading || spend.reads.roster !== "ready" ? null : (
          <p className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted">
              It is just you so far. Each person you add shows up here with what
              they spend and the limit they work under.
            </span>
            {/* People adds to the selected workspace, so the one this page is
                narrowed to is selected first; with none selected, the
                organization's own invitations are the way in. */}
            <Link
              to={selected ? "/people" : "/organization/members"}
              onClick={() => {
                if (workspaceId) select(workspaceId)
              }}
              className="shrink-0 text-link underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
            >
              {selected ? "Add people" : "Invite people"}
            </Link>
          </p>
        )}
      </Section>
      {hasRequests ? (
        <RecentFailures
          window={window}
          now={now}
          workspaceId={workspaceId}
          total={spend.totals?.error_count}
          canSeeAll={canOpenCounts}
          onOpen={pointShell}
        />
      ) : null}
      {editing ? (
        <SetLimitDialog
          key={`${editing.scope}:${editing.scopeId}`}
          target={editing}
          {...limitDialogCopy(editing)}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
    </PageStack>
  )
}
