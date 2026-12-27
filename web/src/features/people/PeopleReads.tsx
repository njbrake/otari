import { useIsOrganizationManager } from "@/features/organization/access"
import { INVITATIONS_PAGE_SIZE } from "@/features/organization/OrganizationInvitationsTable"
import { canManageWorkspace } from "@/features/organization/roles"
import { useKeys } from "@/shared/api/apiKeys"
import { useAllSpendCeilings } from "@/shared/api/budgets"
import {
  useOrganizationContext,
  useOrganizationInvitations,
  useOrganizationMembers,
} from "@/shared/api/organizations"
import { useSelectedWorkspace } from "@/shared/hooks/SelectedWorkspace"

/** What People opens on, less the month's usage: the roster, its keys and limits, and the invitations beside it. */
export default function PeopleReads() {
  const { selected } = useSelectedWorkspace()
  const context = useOrganizationContext().data
  useOrganizationMembers()
  useKeys()
  useAllSpendCeilings(useIsOrganizationManager())
  useOrganizationInvitations(
    {
      skip: 0,
      limit: INVITATIONS_PAGE_SIZE,
      workspaceId: selected?.workspace_id ?? "",
    },
    canManageWorkspace(context, selected?.role) && selected !== null,
  )
  return null
}
