import {
  activeProjectIdFromLocation,
  readActiveProjectContext,
  resolveActiveProjectStudioTarget,
} from "@/domains/creator/public/active-project-context";
import { useCampus } from "@/shared/components/spatial-campus/campus-context";
import type { CreatorMarketplaceInstallReceiptState } from "@/shared/lib/creator-marketplace-install-receipt";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import {
  marketStudioHandoff,
  type MarketStudioHandoff,
  type MarketStudioHandoffOptions,
} from "../models/market-studio-handoff";

/**
 * Reuses the current tab's owner-scoped campus document receipt first, then falls back
 * to the active project context before defaulting to an identity-free Studio entry.
 */
export function useMarketStudioHandoff(
  record: Pick<CreatorMarketplaceResourceRecord, "id" | "kind" | "resourceVersion">,
  installState: CreatorMarketplaceInstallReceiptState = "no-verified-receipt",
  options?: MarketStudioHandoffOptions,
): MarketStudioHandoff {
  const campus = useCampus();
  const explicitProjectId = options?.activeProjectId
    ?? (typeof window === "undefined"
      ? null
      : activeProjectIdFromLocation(window.location.pathname, window.location.search)
        ?? readActiveProjectContext(window.sessionStorage));
  const activeTarget = !campus?.returnHref && explicitProjectId
    ? resolveActiveProjectStudioTarget(explicitProjectId)
    : null;
  const studioTargetHref = campus?.returnHref ?? activeTarget?.documentHref ?? null;
  return marketStudioHandoff(record, installState, studioTargetHref, {
    activeProjectId: campus?.returnHref ? undefined : explicitProjectId,
    returnTo: options?.returnTo,
  });
}
