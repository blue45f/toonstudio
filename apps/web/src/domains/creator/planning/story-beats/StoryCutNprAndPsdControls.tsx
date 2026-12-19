/**
 * 선택 컷의 4레이어 PSD 내보내기와 실픽셀 NPR 효과선 베이킹 조작.
 */
import { Layers, Sparkles } from "lucide-react";
import { useState } from "react";
import {
  PLOTR_EFFECT_LINE_LABELS,
  type PlotrCutCard,
  type PlotrDocumentState,
  type PlotrEffectLineKind,
} from "./story-beat-types";
import type { RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { exportCutSeparatedPsdBytes, triggerStoryPsdDownload } from "./story-cut-layered-psd";
import { bakeCutNprEffectLinesOnDevice } from "./story-npr-effect-and-continuity";

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCutPsdExportButton({
  document,
  cut,
  inkThreshold,
  disabled,
}: {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly inkThreshold: number;
  readonly disabled: boolean;
}) {
  const [statusKo, setStatusKo] = useState<string | null>(null);
  const handleExportPsd = async () => {
    if (disabled) return;
    try {
      const psdBytes = await exportCutSeparatedPsdBytes(document, cut, inkThreshold);
      const safeName = `${document.title.trim() || "story"}-${cut.sceneTitle}`.replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
      if (triggerStoryPsdDownload(`${safeName}-4layers.psd`, psdBytes)) {
        setStatusKo(`${cut.sceneTitle}을 배경·셀채색·조명·선화 4레이어 PSD(${psdBytes.byteLength.toLocaleString()}B)로 내보냈어요.`);
        return;
      }
    } catch (err) {
      setStatusKo(err instanceof Error ? err.message : "PSD 레이어 파일을 만들지 못했어요.");
      return;
    }
    setStatusKo("PSD 레이어 파일을 내려받지 못했어요.");
  };
  return (
    <>
      <button type="button" data-testid={`story-cut-export-psd-btn-${cut.id}`} disabled={disabled} onClick={() => { void handleExportPsd(); }} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
        <Layers className="size-3.5 text-accent" aria-hidden="true" />
        <span>PSD 4레이어 내보내기</span>
      </button>
      {statusKo ? <p role="status" className="basis-full text-fg-2">{statusKo}</p> : null}
    </>
  );
}

export function StoryCutNprBakeControls({
  cut,
  disabled,
  onBake,
}: {
  readonly cut: PlotrCutCard;
  readonly disabled: boolean;
  readonly onBake: (
    updater: (prev: PlotrDocumentState, sourceBuffer?: RawRgbaBuffer) => PlotrDocumentState,
    notice: string,
  ) => void;
}) {
  const [nprEffect, setNprEffect] = useState<Exclude<PlotrEffectLineKind, "none">>(
    cut.effectLine !== "none" ? cut.effectLine : "focus",
  );
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
      <select
        aria-label={`${cut.sceneTitle} 실픽셀 만화 효과선 종류`}
        data-testid={`story-cut-npr-effect-select-${cut.id}`}
        disabled={disabled}
        value={nprEffect}
        onChange={(e) => setNprEffect(e.target.value as Exclude<PlotrEffectLineKind, "none">)}
        className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
      >
        {(["focus", "speed", "fall", "flash"] as const).map((kind) => (
          <option key={kind} value={kind}>{PLOTR_EFFECT_LINE_LABELS[kind]}</option>
        ))}
      </select>
      <button
        type="button"
        data-testid={`story-cut-bake-effect-btn-${cut.id}`}
        disabled={disabled}
        onClick={() =>
          onBake(
            (prev, sourceBuffer) => bakeCutNprEffectLinesOnDevice(prev, cut.id, nprEffect, sourceBuffer),
            `${cut.sceneTitle} 이미지 위에 '${PLOTR_EFFECT_LINE_LABELS[nprEffect]}' 실픽셀 효과선을 합성했어요.`,
          )
        }
        className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
      >
        <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
        <span>실픽셀 효과선 베이킹</span>
      </button>
    </div>
  );
}
