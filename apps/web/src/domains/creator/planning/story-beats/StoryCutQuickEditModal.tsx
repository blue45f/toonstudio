/**
 * 선택 컷 인라인 부분 편집 · 전경/배경 분리 · 1클릭 선화 자동 채색 드로어.
 *
 * - 마퀴(사각 영역) 오버레이를 눈으로 보며 지정한 부분만 다시 그리거나(인페인팅),
 *   배경 투명화(전경만), 배경만 남기기, 좌우 반전(F), 선화 자동 채색을 1클릭으로 실행한다.
 */
import { Eraser, FlipHorizontal2, ImageMinus, Paintbrush, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import {
  applyCutCanvasRegionEdit,
  clampRegionRect,
  colorizeCutLineartOnDevice,
  type NormalizedRegionRect,
} from "./story-cut-canvas-edit-engine";

export interface StoryCutQuickEditModalProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
  readonly onClose: () => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCutQuickEditModal({
  document: _document,
  cut,
  disabled = false,
  onUpdateDocument,
  onClose,
}: StoryCutQuickEditModalProps) {
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [region, setRegion] = useState<NormalizedRegionRect>({
    x: 0.24,
    y: 0.18,
    width: 0.52,
    height: 0.46,
  });
  const [instructionKo, setInstructionKo] = useState("");
  const [inkThreshold, setInkThreshold] = useState(96);

  const previewImageUrl = cut.generatedImage?.dataUrl ?? cut.contiSketchDataUrl ?? null;

  const updateRegionField = (field: keyof NormalizedRegionRect, pctValue: number) => {
    setRegion((prev) => clampRegionRect({ ...prev, [field]: pctValue / 100 }));
  };

  const handleRunInpaint = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) =>
        applyCutCanvasRegionEdit({
          doc: prev,
          cutId: cut.id,
          operation: "inpaint-region",
          region,
          instructionKo: instructionKo.trim() || "선택 영역 디테일과 광원 보정",
        }).nextDocument,
      `${cut.sceneTitle}의 선택 영역만 부분 재생성했어요(바깥 영역 보존).`,
    );
  };

  return (
    <section
      ref={sectionRef}
      aria-label={`${cut.sceneTitle} 부분 편집 및 선화 채색`}
      data-testid={`story-cut-quick-edit-drawer-${cut.id}`}
      className="space-y-3 rounded-xl border border-accent/45 bg-panel p-3 text-xs [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <h4 className="font-bold text-fg">{cut.sceneTitle} · 부분 편집 · 배경 분리 · 즉시 채색</h4>
          <p className="mt-0.5 text-fg-2">
            영역을 골라 그 부분만 다시 그리거나 전경·배경 분리, 좌우 반전, 선화 셀 채색을 바로 적용해요.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`${BTN} border-line bg-card text-fg-2 hover:bg-raised hover:text-fg`}
        >
          닫기
        </button>
      </header>

      <div className="grid gap-3 md:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        <div
          data-testid={`story-region-preview-box-${cut.id}`}
          className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-line bg-card"
        >
          {previewImageUrl ? (
            <img
              src={previewImageUrl}
              alt={`${cut.sceneTitle} 영역 선택 미리보기`}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center p-3 text-center text-fg-3">
              손그림·생성 이미지가 없어도 기본 구도 위에 바로 채색·생성해요
            </div>
          )}
          <div
            data-testid={`story-marquee-overlay-${cut.id}`}
            style={{
              left: `${Math.round(region.x * 100)}%`,
              top: `${Math.round(region.y * 100)}%`,
              width: `${Math.round(region.width * 100)}%`,
              height: `${Math.round(region.height * 100)}%`,
            }}
            className="pointer-events-none absolute rounded-md border-2 border-dashed border-accent bg-accent-soft/35"
          >
            <span className="inline-block rounded-br bg-accent px-1.5 py-0.5 text-xs font-semibold text-on-accent tabular-nums">
              선택 {Math.round(region.width * 100)}×{Math.round(region.height * 100)}%
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["가로 위치", "x", Math.round(region.x * 100), 0, 85],
                ["세로 위치", "y", Math.round(region.y * 100), 0, 85],
                ["선택 너비", "width", Math.round(region.width * 100), 10, 100],
                ["선택 높이", "height", Math.round(region.height * 100), 10, 100],
              ] as const
            ).map(([label, key, val, min, max]) => (
              <label key={key} className="block space-y-0.5 text-fg-2">
                <span className="flex justify-between tabular-nums">
                  <span>{label}</span>
                  <strong className="text-fg">{val}%</strong>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={5}
                  disabled={disabled}
                  aria-label={`${cut.sceneTitle} ${label}`}
                  value={val}
                  onChange={(e) => updateRegionField(key, Number(e.target.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              data-testid={`story-region-inpaint-input-${cut.id}`}
              disabled={disabled}
              value={instructionKo}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleRunInpaint();
                }
              }}
              onChange={(e) => setInstructionKo(e.target.value)}
              placeholder="선택 영역 수정 지시 (예: 손에 은빛 회중시계 추가, 눈빛 강조)"
              aria-label={`${cut.sceneTitle} 선택 영역 수정 지시`}
              className="min-h-11 min-w-[12rem] flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
            />
            <button
              type="button"
              data-testid={`story-region-inpaint-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleRunInpaint}
              className={`${BTN} border-accent bg-accent text-on-accent`}
            >
              <Wand2 className="size-3.5" aria-hidden="true" />
              <span>선택 영역 다시 그리기</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
            <button
              type="button"
              data-testid={`story-cut-remove-bg-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onUpdateDocument(
                  (prev) =>
                    applyCutCanvasRegionEdit({
                      doc: prev,
                      cutId: cut.id,
                      operation: "remove-bg",
                    }).nextDocument,
                  `${cut.sceneTitle}에서 배경을 투명하게 지우고 인물만 남겼어요.`,
                )
              }
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <ImageMinus className="size-3.5 text-accent" aria-hidden="true" />
              <span>배경 지움(전경만)</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-keep-bg-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onUpdateDocument(
                  (prev) =>
                    applyCutCanvasRegionEdit({
                      doc: prev,
                      cutId: cut.id,
                      operation: "keep-bg-only",
                    }).nextDocument,
                  `${cut.sceneTitle}에서 인물을 빼고 배경판만 남겼어요.`,
                )
              }
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Eraser className="size-3.5 text-accent" aria-hidden="true" />
              <span>배경만 남기기</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-flip-h-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onUpdateDocument(
                  (prev) =>
                    applyCutCanvasRegionEdit({
                      doc: prev,
                      cutId: cut.id,
                      operation: "flip-h",
                    }).nextDocument,
                  `${cut.sceneTitle}을 좌우 반전했어요.`,
                )
              }
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <FlipHorizontal2 className="size-3.5 text-accent" aria-hidden="true" />
              <span>좌우 반전</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
            <label className="inline-flex min-h-11 items-center gap-2 text-fg-2">
              <span>선화 추출 감도</span>
              <input
                type="range"
                min={32}
                max={200}
                step={8}
                disabled={disabled}
                aria-label="선화 자동 채색 추출 감도"
                value={inkThreshold}
                onChange={(e) => setInkThreshold(Number(e.target.value))}
                className="w-20 accent-accent"
              />
              <span className="tabular-nums">{inkThreshold}</span>
            </label>

            <button
              type="button"
              data-testid={`story-modal-autocolor-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onUpdateDocument(
                  (prev) => colorizeCutLineartOnDevice(prev, cut.id, { inkThreshold }),
                  `${cut.sceneTitle} 선화에 인물 팔레트·조명 셀 채색을 바로 입혔어요.`,
                )
              }
              className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
            >
              <Paintbrush className="size-3.5" aria-hidden="true" />
              <span>이 컷 선화 즉시 채색</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
