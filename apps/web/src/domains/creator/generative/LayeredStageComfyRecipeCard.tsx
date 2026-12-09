import { Download, History, RotateCcw } from "lucide-react";
import type { JSX } from "react";

import type { ComfyProvenanceRecipeSnapshot } from "../ai/studio-conti-layered-roundtrip-bridge";

interface LayeredStageComfyRecipeCardProps {
  readonly layerName: string;
  readonly recipe: ComfyProvenanceRecipeSnapshot;
  readonly locked: boolean;
  readonly onRestoreToRuntime: (recipe: ComfyProvenanceRecipeSnapshot) => void;
  readonly onDownloadManifest: (recipe: ComfyProvenanceRecipeSnapshot) => void;
}

export function LayeredStageComfyRecipeCard({
  layerName,
  recipe,
  locked,
  onRestoreToRuntime,
  onDownloadManifest,
}: LayeredStageComfyRecipeCardProps): JSX.Element {
  return (
    <section
      data-testid="layered-active-comfy-recipe-card"
      aria-label="선택 레이어의 ComfyUI 박제 레시피"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/45 bg-panel p-3 text-xs [word-break:keep-all]"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <History
            size={14}
            className="shrink-0 text-accent"
            aria-hidden="true"
          />
          <span className="font-bold text-accent">
            ComfyUI 생성 레시피 박제 레이어
          </span>
          <span className="truncate font-semibold text-fg">· {layerName}</span>
        </div>

        <p className="font-mono text-xs tabular-nums text-fg-2">
          템플릿 <strong className="text-fg">{recipe.templateId}</strong> · 시드{" "}
          <strong className="text-fg">#{recipe.seed}</strong> · 이미지 해시{" "}
          <strong className="text-fg">{recipe.imageContentHash}</strong>
        </p>

        <p className="font-mono text-[11px] tabular-nums text-fg-3">
          체크포인트: {recipe.checkpointName || "(기본 모델)"} · ControlNet:{" "}
          {recipe.controlNetName || "(미지정)"} · 가이드:{" "}
          {recipe.guideImageName || "(없음)"} · 얼굴 참조:{" "}
          {recipe.faceReferenceImageName || "(없음)"}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={locked}
          data-testid="layered-restore-comfy-recipe-btn"
          onClick={() => onRestoreToRuntime(recipe)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
        >
          <RotateCcw size={13} aria-hidden="true" />
          <span>이 레이어 레시피로 ComfyUI 설정 복원</span>
        </button>

        <button
          type="button"
          disabled={locked}
          data-testid="layered-download-comfy-recipe-btn"
          onClick={() => onDownloadManifest(recipe)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
        >
          <Download size={13} aria-hidden="true" />
          <span>레시피 .json 저장</span>
        </button>
      </div>
    </section>
  );
}
