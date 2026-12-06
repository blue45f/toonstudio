import { Suspense, useEffect, useMemo, useState } from "react";
import { r3c04StatusText } from "../studio-r3c04-status-i18n";
import { useLocation, useNavigate } from "react-router-dom";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioExternalReviewPanel } from "./StudioExternalReviewPanel";
import { resolveStudioExternalReviewEntry } from "./studio-external-review-entry";
import {
  buildProductionHubSafeShareHref,
  downloadProductionHubSurfacesCsv,
} from "./studio-production-hub-csv";
import { resolveStudioProductionScope } from "./studio-production-scope";
import {
  StudioProductionHubPage as StudioProductionHubPageV2,
  type StudioProductionSurface,
} from "./StudioProductionHubPageV2";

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
  const location = useLocation();
  const navigate = useNavigate();
  const [copiedSurfaceLink, setCopiedSurfaceLink] = useState(false);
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
            토큰이 없거나 중복됐거나 작품 범위 파라미터와 충돌해요. 원고와 권한은 변경하지 않았어요.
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

  return (
    <PreserveLinkQueryParams params={preserveDemo ? { demo: "1" } : {}}>
      {props.surface === "projects" ? (
        <h1 className="sr-only">내 제작 작업</h1>
      ) : props.surface === "review" ? (
        <h1 className="sr-only">검토 및 승인</h1>
      ) : null}
      <StudioProductionHubPageV2 {...props} />
      <div className="mx-auto max-w-[1920px] space-y-3 px-3 pb-6 sm:px-5">
        {scopeResolution.valid ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-testid="production-hub-copy-link"
              onClick={() => {
                const href = buildProductionHubSafeShareHref(
                  window.location.origin,
                  location.pathname,
                  location.search,
                );
                void navigator.clipboard?.writeText?.(href);
                setCopiedSurfaceLink(true);
              }}
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg-2 hover:border-accent/60 hover:text-fg"
            >
              {copiedSurfaceLink ? "화면 링크 복사됨" : "현재 화면 링크 복사"}
            </button>
            <button
              type="button"
              data-testid="production-hub-export-csv"
              onClick={() =>
                downloadProductionHubSurfacesCsv({
                  activeSurface: props.surface,
                  projectScopeKey: projectRoleKey,
                  demoMode: preserveDemo,
                })
              }
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg-2 hover:border-accent/60 hover:text-fg"
            >
              제작 허브 표면 CSV
            </button>
          </div>
        ) : null}
        <Suspense fallback={null}>
          <LazyStudioProductionRoleSwitcherSection projectKey={projectRoleKey} />
        </Suspense>
      </div>
    </PreserveLinkQueryParams>
  );
}

export type { StudioProductionSurface };
