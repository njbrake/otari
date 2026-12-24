import { Link } from "@tanstack/react-router"
import { Button } from "@/design-system/actions/Button"
import { EmptyState } from "@/design-system/feedback/EmptyState"
import { ErrorBanner } from "@/design-system/feedback/ErrorBanner"
import { PageLoading } from "@/design-system/feedback/PageLoading"
import { PageIntro } from "@/design-system/layout/PageIntro"
import { KpiCell } from "@/design-system/metrics/KpiCell"
import { KpiStrip } from "@/design-system/metrics/KpiStrip"
import { MemberAvatar } from "@/features/account/avatar/MemberAvatar"
import {
  canManageWorkspace,
  isManagementRole,
  membershipLabel,
} from "@/features/organization/roles"
import {
  INHERITED_ACCESS,
  isInheritedMember,
  organizationManagerLabel,
  orgRoleNote,
  workspaceRoleOf,
} from "@/features/people/addPeople"
import { PersonBreakdown } from "@/features/people/PersonBreakdown"
import { PersonBudget } from "@/features/people/PersonBudget"
import { PersonSessions } from "@/features/people/PersonSessions"
import { activeKeysOf } from "@/features/people/people"
import { personActions } from "@/features/people/personActions"
import {
  DEFAULT_PERSON_CUT,
  formatSpend,
  personCutOf,
  splitTotals,
} from "@/features/people/personBreakdownModel"
import {
  DEFAULT_PERSON_PERIOD,
  PERSON_PERIODS,
  personPeriodFromUrl,
} from "@/features/people/personPeriod"
import { RemovePersonDialog } from "@/features/people/RemovePersonDialog"
import { usePeople } from "@/features/people/usePeople"
import { usePersonSpend } from "@/features/people/usePersonSpend"
import { useWorkspaceAction } from "@/features/people/useWorkspaceAction"
import { WorkspaceRoleSelect } from "@/features/people/WorkspaceRoleSelect"
import { figureLabel, windowOf, windowWords } from "@/features/spend/period"
import { SpendPeriodPicker } from "@/features/spend/SpendPeriodPicker"
import { usePageClock } from "@/features/spend/usePageClock"
import { sortFromUrl, sortToUrl } from "@/features/usage/breakdownSort"
import { useKeys } from "@/shared/api/apiKeys"
import { useOrganizationContext } from "@/shared/api/organizations"
import { BackLink } from "@/shared/components/BackLink"
import {
  formatNumber,
  formatRelative,
  formatTokens,
  formatUsd,
} from "@/shared/helpers/format"
import { useUrlState } from "@/shared/helpers/urlState"
import { useSelectedWorkspace } from "@/shared/hooks/SelectedWorkspace"
import { useSurfaces } from "@/shared/hooks/useDeployment"

/** "In the last 7 days", for a line that opens with it. */
const sentenceCase = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1)

const URL_DEFAULTS = {
  period: DEFAULT_PERSON_PERIOD,
  by: DEFAULT_PERSON_CUT,
  sort: "",
  order: "",
}

/**
 * One person over a window, this month unless the URL picks another: their
 * spend as Home reads it (what counts toward their budgets, and what is only
 * tracked), tokens, sessions and refusals, with their API keys beside it, the
 * spend rule that applies to them, where the spend went, and their sessions.
 * A deployment that records no sessions shows none of them.
 */
export function PersonPage({ personId }: { personId: string }) {
  const hasSessions = useSurfaces()("traces")
  // One clock for the page's life, so its windows and query keys hold still.
  const [now, refreshClock] = usePageClock()
  const { get, patch } = useUrlState(URL_DEFAULTS)
  const period = personPeriodFromUrl(get("period"))
  const cut = personCutOf(get("by")).value
  const window = windowOf(period, now)
  const people = usePeople(window, now, { personId })
  const context = useOrganizationContext().data
  const { selected } = useSelectedWorkspace()
  // The list `usePeople` counts from, for when a key was last used.
  const keys = useKeys()
  const [isRemoveOpen, openRemove, closeRemove] = useWorkspaceAction<true>(
    selected?.workspace_id,
  )
  const person = people.rows.find((row) => row.id === personId)
  const userId = person && !person.isOutsideView ? person.userId : undefined
  const sort = sortFromUrl(get("sort"), get("order"))
  const spend = usePersonSpend(userId ?? "", window, cut, sort, Boolean(userId))
  const split = splitTotals(spend.budgeted?.totals, spend.exempt?.totals)

  if (people.isLoading) return <PageLoading />
  if (!person) {
    return people.error ? (
      <>
        <BackLink to="/people" label="People" />
        <ErrorBanner error={people.error} />
      </>
    ) : (
      <>
        <BackLink to="/people" label="People" />
        <EmptyState
          title="No person at this link"
          description="They may have been removed from the organization."
        />
      </>
    )
  }

  // The row actions of the workspace selected in the rail, as People offers them.
  const actions = personActions({
    member: person.member,
    workspaceId: selected?.workspace_id,
    canManageWorkspace: canManageWorkspace(context, selected?.role),
    callerMemberId: context?.organization_member_id,
  })
  const workspaceRole = selected
    ? workspaceRoleOf(person.member, selected.workspace_id)
    : undefined
  const viewerLimit = orgRoleNote(person.role, workspaceRole)
  const managedUsageOnly =
    !person.isOutsideView &&
    !isManagementRole(context?.role) &&
    person.member.organization_member_id !== context?.organization_member_id
  const hidden = person.isOutsideView ? "—" : undefined
  const hiddenWhy = person.isOutsideView ? "Private" : undefined
  const teams = isManagementRole(person.role)
    ? "Every workspace"
    : person.teams.length > 0
      ? `${person.teams.join(", ")} ${person.teams.length > 1 ? "workspaces" : "workspace"}`
      : ""
  const lastUsed = activeKeysOf(keys.data ?? [], person.member, now)
    .map((key) => key.last_used_at)
    .filter((at): at is string => typeof at === "string")
    .sort()
    .at(-1)

  return (
    <>
      <BackLink to="/people" label="People" />
      <PageIntro
        title={person.name}
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <SpendPeriodPicker
              value={period}
              options={PERSON_PERIODS}
              onChange={(next) => {
                refreshClock()
                patch({ period: next })
              }}
            />
            {actions.changeRole && selected && person.member.user_id ? (
              <WorkspaceRoleSelect
                key={person.member.user_id}
                label={`Role in ${selected.name}`}
                name={person.name}
                userId={person.member.user_id}
                orgRole={person.role}
                currentRole={workspaceRole ?? "member"}
                workspaceId={selected.workspace_id}
                workspaceName={selected.name}
              />
            ) : null}
            {actions.remove ? (
              <Button variant="danger" onPress={() => openRemove(true)}>
                Remove from workspace
              </Button>
            ) : null}
          </span>
        }
        detail={
          <span className="inline-flex flex-wrap items-center gap-2">
            <MemberAvatar
              userId={person.member.user_id}
              face={person.member.avatar_face}
            />
            {[
              organizationManagerLabel(person.role) ??
                (selected && workspaceRole
                  ? `${membershipLabel(workspaceRole)} in ${selected.name}`
                  : ""),
              teams,
              person.email,
            ]
              .filter(Boolean)
              .join(" · ")}
            {selected &&
            isInheritedMember(person.member, selected.workspace_id) ? (
              <span className="basis-full text-caption">
                {INHERITED_ACCESS} in {selected.name}
              </span>
            ) : null}
            {viewerLimit ? (
              <span className="basis-full text-caption">
                {viewerLimit.sentence}
              </span>
            ) : null}
          </span>
        }
      />
      <ErrorBanner error={people.error} />

      {managedUsageOnly ? (
        <p className="text-body text-muted">
          Usage includes only the workspaces you manage.
        </p>
      ) : null}
      <KpiStrip isEmpty={false} columns={hasSessions ? 5 : 4}>
        <KpiCell
          // "Charged" rather than Home's "Spent": Home counts exempt spend too, so
          // the two figures differ by the line below, which reconciles them.
          label={figureLabel("Charged", window)}
          value={hidden ?? (split ? formatUsd(split.budgeted) : "—")}
          subline={
            hiddenWhy ??
            (!split
              ? spend.error
                ? "Could not load"
                : "Loading"
              : split.exemptRequests > 0
                ? `+${formatSpend(split.exempt)} not charged`
                : window.label)
          }
        />
        <KpiCell
          label={figureLabel("Tokens", window)}
          value={
            hidden ?? (person.unread.spend ? "—" : formatTokens(person.tokens))
          }
          subline={
            hiddenWhy ??
            (person.unread.spend
              ? window.label
              : `${formatNumber(person.spendRow?.requests ?? 0)} requests`)
          }
        />
        {hasSessions ? (
          <KpiCell
            label={figureLabel("Sessions", window)}
            value={
              hidden ??
              (person.unread.sessions ? "—" : formatNumber(person.sessions))
            }
            subline={hiddenWhy ?? window.label}
          />
        ) : null}
        <KpiCell
          label="Refused requests"
          value={
            hidden ??
            (person.unread.refusals ? "—" : formatNumber(person.refusals))
          }
          severity={
            person.refusals > 0 && !person.unread.refusals
              ? { status: "warn", word: "Review" }
              : undefined
          }
          subline={hiddenWhy ?? sentenceCase(windowWords(window))}
        />
        <KpiCell
          label="Active API keys"
          value={
            person.unread.keys || person.apiKeys === undefined
              ? "—"
              : formatNumber(person.apiKeys)
          }
          subline={
            person.unread.keys
              ? window.label
              : person.apiKeys === undefined
                ? "Not shown to you"
                : person.apiKeys === 0
                  ? "None active"
                  : lastUsed
                    ? `Used ${formatRelative(lastUsed)}`
                    : "Never used"
          }
          // On the line under the figure rather than as a graphic: no other
          // cell here has one, and one cell with a graphic row drops its
          // neighbors' figures off its baseline.
          delta={
            person.apiKeys && person.userId ? (
              <Link
                to="/keys"
                search={{ owner: person.userId }}
                className="shrink-0 text-link underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
              >
                See their API keys
              </Link>
            ) : undefined
          }
        />
      </KpiStrip>

      <PersonBudget
        person={person}
        ceilings={people.ceilings}
        isReadFailed={Boolean(people.error)}
      />

      {userId ? (
        <>
          <PersonBreakdown
            person={person}
            userId={userId}
            window={window}
            cut={cut}
            onCutChange={(next) => patch({ by: next })}
            sort={sort}
            onSort={(next) => patch(sortToUrl(next))}
            spend={spend}
            keys={keys.data ?? []}
          />
          {hasSessions ? (
            <PersonSessions person={person} userId={userId} window={window} />
          ) : null}
        </>
      ) : (
        <p className="text-body text-muted">
          {person.isOutsideView
            ? "You can only see another person’s usage in workspaces you manage."
            : hasSessions
              ? "No sessions yet."
              : "No requests yet."}
        </p>
      )}

      {selected && isRemoveOpen ? (
        <RemovePersonDialog
          person={person}
          workspaceId={selected.workspace_id}
          workspaceName={selected.name}
          isOpen
          onOpenChange={(open) => {
            if (!open) closeRemove()
          }}
        />
      ) : null}
    </>
  )
}
