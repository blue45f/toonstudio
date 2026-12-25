import { useCallback } from "react";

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
  marketStudioResourceHref,
  type MarketStudioHandoff,
  type MarketStudioHandoffOptions,
} from "../models/market-studio-handoff";

function useResolvedMarketStudioTarget(activeProjectIdOption?: string | null) {
  const campus = useCampus();
  const explicitProjectId = activeProjectIdOption
    ?? (typeof window === "undefined"
      ? null
      : activeProjectIdFromLocation(window.location.pathname, window.location.search)
        ?? readActiveProjectContext(window.sessionStorage));
  const activeTarget = !campus?.returnHref && explicitProjectId
    ? resolveActiveProjectStudioTarget(explicitProjectId)
    : null;
  const studioTargetHref = campus?.returnHref ?? activeTarget?.documentHref ?? null;
  const activeProjectId = campus?.returnHref ? undefined : explicitProjectId;
  return { studioTargetHref, activeProjectId };
}

/**
 * Reuses the current tab's owner-scoped campus document receipt first, then falls back
 * to the active project context before defaulting to an identity-free Studio entry.
 */
export function useMarketStudioHandoff(
  record: Pick<CreatorMarketplaceResourceRecord, "id" | "kind" | "resourceVersion">,
  installState: CreatorMarketplaceInstallReceiptState = "no-verified-receipt",
  options?: MarketStudioHandoffOptions,
): MarketStudioHandoff {
  const { studioTargetHref, activeProjectId } = useResolvedMarketStudioTarget(
    options?.activeProjectId,
  );
  return marketStudioHandoff(record, installState, studioTargetHref, {
    activeProjectId,
    returnTo: options?.returnTo,
    entryId: options?.entryId,
    colorHex: options?.colorHex,
  });
}

export function useMarketStudioHrefBuilder(
  resourceId: string,
  baseOptions?: Pick<MarketStudioHandoffOptions, "activeProjectId" | "returnTo">,
): (overrides?: Pick<MarketStudioHandoffOptions, "entryId" | "colorHex">) => string {
  const { studioTargetHref, activeProjectId } = useResolvedMarketStudioTarget(
    baseOptions?.activeProjectId,
  );
  const returnTo = baseOptions?.returnTo;
  return useCallback(
    (overrides?: Pick<MarketStudioHandoffOptions, "entryId" | "colorHex">) =>
      marketStudioResourceHref(resourceId, studioTargetHref, {
        activeProjectId,
        returnTo,
        entryId: overrides?.entryId,
        colorHex: overrides?.colorHex,
      }),
    [activeProjectId, resourceId, returnTo, studioTargetHref],
  );
}
