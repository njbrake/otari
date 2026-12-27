import { useKeyBudgets } from "@/features/keys/KeyBudgetField"
import { useKeys } from "@/shared/api/apiKeys"
import { useModels } from "@/shared/api/models"
import {
  useDeploymentOperator,
  useOrganizationMembers,
} from "@/shared/api/organizations"
import { useWorkspaces } from "@/shared/api/workspaces"
import { useNarrowingWorkspace } from "@/shared/hooks/SelectedWorkspace"

/** What API keys opens on, less its usage: the workspace's keys, their caps and the models. */
export default function KeysReads() {
  const { isOperator } = useDeploymentOperator()
  const workspaceId = useNarrowingWorkspace()
  useKeys(workspaceId || undefined, workspaceId !== null)
  useKeyBudgets(isOperator)
  useOrganizationMembers()
  useWorkspaces()
  useModels()
  return null
}
