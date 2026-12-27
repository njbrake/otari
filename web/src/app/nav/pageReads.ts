import type { ComponentType } from "react"
import type { NavPath } from "@/app/nav/types"

/**
 * Each page's own query hooks, drawing nothing. The operator's are checked by
 * `e2e/parity.instant.spec.ts`, which lists these paths too. Home is left out,
 * and People, Routing and API keys leave out their traffic: those reads cover up
 * to a month of usage, so they wait for the page to be opened.
 */
export const PAGE_READS: Partial<
  Record<NavPath, () => Promise<{ default: ComponentType }>>
> = {
  "/traces": () => import("@/features/traces/SessionsReads"),
  "/people": () => import("@/features/people/PeopleReads"),
  "/guardrails": () => import("@/features/rules/GuardrailsReads"),
  "/routing": () => import("@/features/routing/RoutingReads"),
  "/models": () => import("@/features/models/ModelCatalogReads"),
  "/tools": () => import("@/features/tools/ToolsReads"),
  "/mcp-servers": () => import("@/features/tools/McpServersReads"),
  "/keys": () => import("@/features/keys/KeysReads"),
}
