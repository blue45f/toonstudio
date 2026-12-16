/**
 * First-Action Start Surface Port: 1-click recent work resume, 4 format starters,
 * local manuscript import, double-click requestId idempotency, and idle editor warming.
 */

import { buildStudioModeLaunchHref, resolveStudioModeCreationPlan } from "../workspace/mode-creation-plan";
import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { STUDIO_QUICK_START_DEFINITIONS, type StudioQuickStartId } from "./studio-quick-start-launch";
import { useStudioHistoryEntrySessionKey } from "./studio-mode-project-create-session";
import { launchStudioQuickStart } from "./studio-quick-start-launch";

export type StudioStarterFormatId = "webtoon" | "cuttoon" | "illustration" | "motion-toon";

export interface StudioStarterFormatSpec {
  readonly id: StudioStarterFormatId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly subtitleKo: string;
  readonly subtitleEn: string;
  readonly quickStartId?: StudioQuickStartId;
  readonly hrefFallback: string;
}

export const STUDIO_STARTER_FORMATS: readonly StudioStarterFormatSpec[] = Object.freeze([
  {
    id: "webtoon",
    labelKo: "세로 웹툰",
    labelEn: "Vertical Webtoon",
    subtitleKo: "스크롤 컷 · 말풍선",
    subtitleEn: "Scroll panels · Balloons",
    quickStartId: "webtoon",
    hrefFallback: "/studio/new?kind=webtoon&template=webtoon-vertical",
  },
  {
    id: "cuttoon",
    labelKo: "컷툰 · 4컷",
    labelEn: "4-Panel Comic",
    subtitleKo: "정사각 4컷 구성",
    subtitleEn: "4-panel grid layout",
    hrefFallback: "/studio/new?kind=webtoon&template=webtoon-four-cut",
  },
  {
    id: "illustration",
    labelKo: "일러스트",
    labelEn: "Illustration",
    subtitleKo: "자유 브러시 · 채색",
    subtitleEn: "Freehand brushes · Color",
    quickStartId: "draw",
    hrefFallback: "/studio/new?kind=illustration&template=quick-sketch",
  },
  {
    id: "motion-toon",
    labelKo: "모션 웹툰",
    labelEn: "Motion Webtoon",
    subtitleKo: "연출 · 타임라인",
    subtitleEn: "Camera · Timeline",
    hrefFallback: "/studio/motion-webtoon",
  },
]);

export type RecentWorkResumeState =
  | { readonly status: "loading" }
  | { readonly status: "empty" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly title: string; readonly href: string; readonly updatedLabel: string };

const inflightRequests = new Map<string, string>();
let warmedEditorPromise: Promise<void> | null = null;

export function markFirstActionTelemetry(): void {
  if (typeof performance !== "undefined" && typeof performance.mark === "function") {
    try {
      performance.mark("studio:first-action-ready");
    } catch {
      // Ignore restricted performance environments.
    }
  }
}

export function warmStudioEditorOnIdle(): Promise<void> {
  if (!warmedEditorPromise) {
    warmedEditorPromise = import("../studio-cuttoon-editor/studio-chrome-layout")
      .then(() => undefined)
      .catch(() => undefined);
  }
  return warmedEditorPromise;
}

export function executeIdempotentFormatStart(params: {
  readonly formatId: StudioStarterFormatId;
  readonly requestId: string;
  readonly locale: string;
  readonly sessionKey: string;
}): string {
  const cached = inflightRequests.get(params.requestId);
  if (cached) return cached;

  const spec = STUDIO_STARTER_FORMATS.find((item) => item.id === params.formatId);
  if (!spec) {
    throw new Error(`Unsupported starter format: ${params.formatId}`);
  }

  let href: string;
  if (spec.quickStartId && typeof window !== "undefined") {
    href = launchStudioQuickStart({
      id: spec.quickStartId,
      locale: params.locale,
      sessionKey: params.sessionKey,
    });
  } else if (spec.id === "cuttoon" && typeof window !== "undefined") {
    const plan = resolveStudioModeCreationPlan("webtoon", "webtoon-four-cut");
    const created = createStudioProjectWithInitialDocument(
      window.localStorage,
      {
        title: params.locale.startsWith("ko") ? "새 컷툰" : "New 4-panel comic",
        kind: "webtoon",
        templateId: "webtoon-four-cut",
        primaryLocale: params.locale,
        document: {
          kind: plan.document.kind,
          defaultWorkspace: plan.document.workspace,
          width: plan.document.width,
          height: plan.document.height,
          pageCount: plan.document.pageCount,
        },
      },
      window,
    );
    href = buildStudioModeLaunchHref(created, plan);
  } else {
    href = spec.hrefFallback;
  }

  inflightRequests.set(params.requestId, href);
  return href;
}

export function resetFirstActionRequestCacheForTests(): void {
  inflightRequests.clear();
  warmedEditorPromise = null;
}

export function useFirstActionStartPort(locale: string) {
  const sessionKey = useStudioHistoryEntrySessionKey();
  void STUDIO_QUICK_START_DEFINITIONS;
  return {
    locale,
    sessionKey,
    formats: STUDIO_STARTER_FORMATS,
    warmEditor: warmStudioEditorOnIdle,
    startFormat: (formatId: StudioStarterFormatId, requestId: string) =>
      executeIdempotentFormatStart({ formatId, requestId, locale, sessionKey }),
  };
}
