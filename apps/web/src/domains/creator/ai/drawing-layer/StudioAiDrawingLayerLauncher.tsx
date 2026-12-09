import { Suspense, useEffect, useState, useSyncExternalStore } from "react";

import {
  getStudioAiDrawingLayerOpen, subscribeStudioAiDrawingLayerOpen, takeStudioAiDrawingLayerOpen,
} from "./studio-ai-drawing-layer-open";

import type { StudioInspectorAsideModel } from "../../useStudioInspectorAsideModel";
import type { StudioAiDrawingLayerMode } from "./studio-ai-drawing-layer-types";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import "./studio-ai-drawing-layer-launcher-i18n";

const Dialog = lazyRetry(
  () => import("./StudioAiDrawingLayerDialog").then((module) => ({ default: module.StudioAiDrawingLayerDialog })),
  "StudioAiDrawingLayerDialog",
);

/** 이미지 선택 유무와 관계없이 속성 패널에 연결된다. 무거운 UI는 사용자가 열 때만 읽는다. */
export function StudioAiDrawingLayerLauncher({ model }: { readonly model: StudioInspectorAsideModel }) {
  const t = useT();
  const [open, setOpen] = useState<StudioAiDrawingLayerMode | null>(null);
  const request = useSyncExternalStore(subscribeStudioAiDrawingLayerOpen, getStudioAiDrawingLayerOpen, getStudioAiDrawingLayerOpen);
  useEffect(() => {
    if (!request) return;
    const mode = takeStudioAiDrawingLayerOpen();
    if (mode) setOpen(mode);
  }, [request]);
  return (
    <div className="space-y-2" data-studio-ai-drawing-launcher="true">
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen("lineart")}
        disabled={model.masterEditMode || model.activeSurfaceReviewLocked || model.collaborationDocumentLocked}
        className="min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg [word-break:keep-all] hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
        {t("studio.aiDrawingLayer.launcher", "AI 선화·그림자")}
      </button>
      {open ? <Suspense fallback={<p role="status" className="text-xs leading-relaxed text-fg-2">{t("studio.aiDrawingLayer.opening", "입력 범위를 선택할 AI 선화·그림자 도구를 열고 있어요.")}</p>}>
        <Dialog key={open} model={model} initialMode={open} onClose={() => setOpen(null)} />
      </Suspense> : null}
    </div>
  );
}
