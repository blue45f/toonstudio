import { Suspense, useEffect, useMemo } from "react";
import { r3c04StatusText } from "../studio-creator-workflow-status-i18n";
import { useLocation, useNavigate } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioExternalReviewPanel } from "./StudioExternalReviewPanel";
import { resolveStudioExternalReviewEntry } from "./studio-external-review-entry";
import { StudioProductionHubActionBar } from "./StudioProductionHubActionBar";
import { resolveStudioProductionScope } from "./studio-production-scope";
import {
  StudioProductionHubPage as StudioProductionHubPageV2,
  type StudioProductionSurface,
} from "./StudioProductionHubPageProduction";

import { PreserveLinkQueryParams } from "@/shared/navigation/router-link";

const LazyStudioProductionRoleSwitcherSection = lazyRetry(
  () => import("./StudioProductionRoleSwitcherSection").then((m) => ({ default: m.StudioProductionRoleSwitcherSection })),
  "StudioProductionRoleSwitcherSection",
);

const DEMO_SURFACES = [
  "projects",
  "review",
  "versions",
  "present",
  "share",
  "join",
] as const satisfies readonly StudioProductionSurface[];

function demoSurfaceHref(surface: StudioProductionSurface): string {
  return `/studio/${surface}?demo=1`;
}

/**
 * Stable route-facing seam for the Studio production surfaces.
 *
 * The implementation lives in `StudioProductionHubPageV2` so the route import
 * remains unchanged while local/demo/server authority modes evolve behind one
 * explicit boundary. This seam also preserves the opt-in `demo=1` capability
 * across links and keyboard navigation; real Work/Remix scopes never inherit it.
 */
export function StudioProductionHubPage(props: {
  readonly surface: StudioProductionSurface;
  readonly onOpenStudio: () => void;
}) {
  const bt = useBilingual("StudioProductionHubPage");
  const location = useLocation();
  const navigate = useNavigate();
  const scopeResolution = useMemo(() => resolveStudioProductionScope(location), [location]);
  const projectRoleKey = scopeResolution.valid ? scopeResolution.scope.key : "draft";
  const externalReviewEntry = useMemo(
    () => props.surface === "review"
      ? resolveStudioExternalReviewEntry(location.search)
      : { kind: "none" } as const,
    [location.search, props.surface],
  );
  const preserveDemo = useMemo(() => {
    if (externalReviewEntry.kind !== "none") return false;
    const resolution = resolveStudioProductionScope(location);
    const params = new URLSearchParams(location.search);
    const demoValues = params.getAll("demo");
    return (
      resolution.valid
      && resolution.scope.key === "draft"
      && demoValues.length === 1
      && demoValues[0] === "1"
    );
  }, [externalReviewEntry.kind, location]);

  useEffect(() => {
    if (externalReviewEntry.kind !== "none" || !preserveDemo) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented
        || event.isComposing
        || event.keyCode === 229
        || event.repeat
        || !event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element
        && target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']")
      ) {
        return;
      }
      const surface = DEMO_SURFACES[Number(event.key) - 1];
      if (!surface) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void navigate(demoSurfaceHref(surface));
    };
    globalThis.addEventListener("keydown", handler, { capture: true });
    return () => globalThis.removeEventListener("keydown", handler, { capture: true });
  }, [externalReviewEntry.kind, navigate, preserveDemo]);

  if (externalReviewEntry.kind === "invalid") {
    return (
      <div className="mx-auto min-h-dvh max-w-5xl px-4 py-8 sm:px-6">
        <section className="rounded-2xl border border-bad/30 bg-bad/10 p-6" role="alert">
          <h1 className="text-lg font-semibold">{r3c04StatusText("studio.r3c04Status.production.hubPage.invalidReviewLink", "검토 링크를 확인할 수 없어요")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-2">
            {bt(
              "보낸 분에게 검토 링크를 다시 받아 주세요. 원고와 접근 권한은 그대로예요.",
              "Ask the sender for a new review link. Your draft and access permissions are unchanged.",
            )}
          </p>
        </section>
      </div>
    );
  }

  if (externalReviewEntry.kind === "valid") {
    return (
      <div className="min-h-dvh bg-bg px-3 py-4 text-fg sm:px-5 sm:py-6">
        <div className="mx-auto max-w-[1920px]">
          <StudioExternalReviewPanel token={externalReviewEntry.token} />
        </div>
      </div>
    );
  }

  const hasOuterHeading = scopeResolution.valid
    && (props.surface === "projects" || props.surface === "review");

  return (
    <PreserveLinkQueryParams params={preserveDemo ? { demo: "1" } : {}}>
      {hasOuterHeading && props.surface === "projects" ? (
        <h1 className="sr-only">{bt("원고 협업", "Draft collaboration")}</h1>
      ) : hasOuterHeading && props.surface === "review" ? (
        <h1 className="sr-only">{bt("검수와 수정", "Review and corrections")}</h1>
      ) : null}
      <StudioProductionHubPageV2 {...props} hasOuterHeading={hasOuterHeading} />
      <div className="mx-auto max-w-[1920px] space-y-3 px-3 pb-6 sm:px-5">
        {scopeResolution.valid ? (
          <StudioProductionHubActionBar
            activeSurface={props.surface}
            projectScopeKey={projectRoleKey}
            demoMode={preserveDemo}
          />
        ) : null}
        <Suspense fallback={null}>
          <LazyStudioProductionRoleSwitcherSection projectKey={projectRoleKey} />
        </Suspense>
      </div>
    </PreserveLinkQueryParams>
  );
}

export type { StudioProductionSurface };
