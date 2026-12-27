import { useRoutingRows } from "@/features/routing/useRoutingRows"

/** What Routing opens on, less its 30 days of traffic. */
export default function RoutingReads() {
  useRoutingRows()
  return null
}
