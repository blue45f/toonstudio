/**
 * 그림 레이어 AI 지우기·채우기·넓히기 실행 버튼(인스펙터 ▸ 이미지 ▸ 빠른 수정·선택·보정 탭, REA 8회차).
 *
 * 정적 import는 요청·대상 검사·문구 모듈뿐이고, 대화 상자는 버튼을 누르거나 외부 열기 요청이 왔을 때만 lazyRetry로
 * 불러온다. 빠른 수정 탭(entry "quick")은 마운트될 때와 대기 요청이 바뀔 때 요청을 꺼내 그 모드로 연다. 선택·보정 탭은
 * 요청을 꺼내지 않는다(한 번만 열리게). 그 탭에서는 캔버스 선택이 있으면 "채우기"로 연다.
 */
import { WandSparkles } from "lucide-react";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";

import { isSelectionUsable } from "../studio-selection-tools";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";

import {
  getStudioFreeLayerEditRequestSnapshot,
  subscribeStudioFreeLayerEditRequest,
  takeStudioFreeLayerEditRequest,
  type StudioFreeLayerEditMode,
} from "./studio-free-image-layer-edit-request";
import {
  inspectStudioFreeLayerEditLauncherTarget,
  STUDIO_FREE_LAYER_EDIT_TARGET_COPY,
} from "./studio-free-image-layer-edit-target";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import "./studio-free-image-layer-edit-i18n";

const LazyStudioFreeImageLayerEditDialog = lazyRetry(
  () => import("./StudioFreeImageLayerEditDialog").then((module) => ({ default: module.StudioFreeImageLayerEditDialog })),
  "StudioFreeImageLayerEditDialog",
);

export interface StudioFreeImageLayerEditLauncherProps {
  readonly model: StudioInspectorAsideModel;
  readonly entry: "quick" | "retouch";
}

export function StudioFreeImageLayerEditLauncher({ model, entry }: StudioFreeImageLayerEditLauncherProps) {
  const t = useT();
  const [openMode, setOpenMode] = useState<StudioFreeLayerEditMode | null>(null);
  const pending = useSyncExternalStore(
    subscribeStudioFreeLayerEditRequest,
    getStudioFreeLayerEditRequestSnapshot,
    getStudioFreeLayerEditRequestSnapshot,
  );
  // 열기 요청 판단과 같은 검사다(백업 때문에 막히는 클리핑은 대화 상자에서 백업을 끄고 풀 수 있어 막지 않는다).
  const blocked = inspectStudioFreeLayerEditLauncherTarget(model.selected, {
    masterEditMode: model.masterEditMode,
    groups: model.groups,
    reviewLocked: model.activeSurfaceReviewLocked,
    collaborationLocked: model.collaborationDocumentLocked,
  });

  useEffect(() => {
    if (entry !== "quick" || blocked || !pending) return;
    const mode = takeStudioFreeLayerEditRequest();
    if (mode) setOpenMode(mode);
  }, [entry, blocked, pending]);

  if (model.selected?.type !== "image") return null;
  const initialMode: StudioFreeLayerEditMode = entry === "retouch" && isSelectionUsable(model.pixelSel) ? "fill" : "remove";
  const reason = blocked ? STUDIO_FREE_LAYER_EDIT_TARGET_COPY[blocked] : null;
  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-card/55 p-2.5" data-studio-free-layer-edit-launcher={entry}>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={blocked !== null}
        onClick={() => setOpenMode(initialMode)}
        className={cn(
          "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-accent/40 bg-accent-soft px-3 text-sm font-semibold text-accent",
          "hover:bg-accent-soft/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        <WandSparkles size={15} aria-hidden="true" />
        {t("studio.freeImageLayerEdit.launcher.title", "AI로 지우기·채우기·넓히기")}
      </button>
      <p className="text-[0.68rem] leading-relaxed text-fg-3" role={reason ? "status" : undefined}>
        {reason
          ? t(reason[0], reason[1])
          : entry === "retouch"
            ? t("studio.freeImageLayerEdit.launcher.hintRetouch", "고른 영역을 AI로 채우거나 지워요.")
            : t("studio.freeImageLayerEdit.launcher.hint", "지우기는 기기에서 무제한, 채우기·넓히기는 무료 AI(하루 장수 제한)로 해요.")}
      </p>
      {openMode ? (
        <Suspense fallback={<StudioPanelLoading labelKey="studio.freeImageLayerEdit.launcher.loading" labelFallback="AI 편집 도구를 여는 중…" />}>
          <LazyStudioFreeImageLayerEditDialog model={model} initialMode={openMode} onClose={() => setOpenMode(null)} />
        </Suspense>
      ) : null}
    </div>
  );
}
