import { isManagementRole } from "@/features/organization/roles"
import type { PersonRow } from "@/features/people/people"
import { useSelectedWorkspace } from "@/shared/hooks/SelectedWorkspace"

/**
 * Sessions and Requests list one workspace, so a link from a person's page
 * opens on one of theirs: `select` a workspace a row's usage is in, when the
 * caller can open it, and `selectTheirs` before a list of everything they did,
 * keeping the selected workspace when it is one of theirs.
 *
 * An organization owner or admin is in every workspace, so theirs are the ones
 * they ran something in (`ranIn`, latest first), then the ones they were added
 * to unless `ranIn` is all of them (`isComplete`).
 */
export function useTheirWorkspace(
  person: PersonRow,
  {
    ranIn = [],
    isComplete = false,
  }: {
    ranIn?: readonly (string | null | undefined)[]
    isComplete?: boolean
  } = {},
): {
  select: (workspaceId: string | undefined) => void
  selectTheirs: () => void
} {
  const { selected, workspaces, select } = useSelectedWorkspace()
  const canOpen = (workspaceId: string) =>
    workspaces.some((one) => one.workspace_id === workspaceId)
  const show = (workspaceId: string | undefined) => {
    if (workspaceId && workspaceId !== selected?.workspace_id) {
      if (canOpen(workspaceId)) select(workspaceId)
    }
  }
  const addedTo = (person.member.workspaces ?? []).map(
    (place) => place.workspace_id,
  )
  const theirs =
    person.member.status === "active" && isManagementRole(person.member.role)
      ? [
          ...ranIn.filter((id): id is string => Boolean(id)),
          ...(isComplete ? [] : addedTo),
        ]
      : addedTo
  return {
    select: show,
    selectTheirs: () => {
      if (!selected || !theirs.includes(selected.workspace_id)) {
        show(theirs.find(canOpen))
      }
    },
  }
}
