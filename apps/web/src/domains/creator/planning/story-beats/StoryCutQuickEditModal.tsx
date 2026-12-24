/**
 * 선택 컷 인라인 부분 편집 · 포인터 드래그 마퀴(M)/자유 올가미(L) · OKLab 전경/배경 분리 · 클로즈업 · 원본 복원 · 즉시 채색 드로어.
 */
import { Eraser, FlipHorizontal2, ImageMinus, Lasso, Paintbrush, RotateCcw, SquareDashed, Wand2, ZoomIn } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { applyPreparedStoryCutEdit, type LocalCutEditCommit } from "./story-cut-local-raster-preparation";
import { useLocalStoryCutEdit } from "./use-local-story-cut-edit";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { StoryCutNprBakeControls, StoryCutPsdExportButton } from "./StoryCutNprAndPsdControls";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import {
  applyCutCanvasRegionEdit,
  clampRegionRect,
  colorizeCutLineartOnDevice,
  restorePreviousCutImage,
  type RawRgbaBuffer,
  type NormalizedPoint2D,
  type NormalizedRegionRect,
} from "./story-cut-canvas-edit-engine";

export interface StoryCutQuickEditModalProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly disabled?: boolean;
  readonly onUpdateDocument: LocalCutEditCommit;
  readonly onClose: () => void;
}

type SelectionToolMode = "marquee" | "lasso";

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCutQuickEditModal({
  document,
  cut,
  disabled = false,
  onUpdateDocument,
  onClose,
}: StoryCutQuickEditModalProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const previewImageRef = useRef<HTMLImageElement>(null);
  const [toolMode, setToolMode] = useState<SelectionToolMode>("marquee");
  const [region, setRegion] = useState<NormalizedRegionRect>({ x: 0.24, y: 0.18, width: 0.52, height: 0.46 });
  const [lassoPoints, setLassoPoints] = useState<readonly NormalizedPoint2D[]>([]);
  const [instructionKo, setInstructionKo] = useState("");
  const [inkThreshold, setInkThreshold] = useState(96);
  const dragAnchorRef = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const request = useLocalStoryCutEdit(`${document.projectId}:${cut.id}`, disabled);
  const isLocked = disabled || request.busy;
  const close = () => { request.cancel(); onClose(); };
  const runEdit = (updater: (prev: PlotrDocumentState) => PlotrDocumentState, noticeKo: string) => {
    if (!isLocked) request.run(() => onUpdateDocument(updater, noticeKo));
  };
  const runRasterEdit = (
    updater: (prev: PlotrDocumentState, sourceBuffer?: RawRgbaBuffer) => PlotrDocumentState,
    notice: string,
    lineartOnly = false,
  ) => {
    if (!isLocked) request.run(signal => applyPreparedStoryCutEdit({
      snapshot: document, targetIds: [cut.id], lineartOnly, commit: onUpdateDocument,
      notice, signal, edit: (prev, sources) => updater(prev, sources.get(cut.id)),
    }));
  };

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      setToolMode("marquee");
    } else if (e.key.toLowerCase() === "l") {
      e.preventDefault();
      setToolMode("lasso");
    } else if (e.key.toLowerCase() === "f" && !isLocked) {
      e.preventDefault();
      runRasterEdit(
        (prev, sourceBuffer) => applyCutCanvasRegionEdit({ doc: prev, cutId: cut.id, sourceBuffer, operation: "flip-h" }).nextDocument,
        resolveJosa(`${cut.sceneTitle}을(를) 좌우 반전했어요.`),
      );
    }
  };

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    el.addEventListener("keydown", listener);
    return () => el.removeEventListener("keydown", listener);
  }, []);

  const previewImageUrl = cut.generatedImage?.dataUrl ?? cut.contiSketchDataUrl ?? null;
  const canRestorePrevious = (cut.sourceImages?.length ?? 0) > 0;

  const toNormPoint = (clientX: number, clientY: number): NormalizedPoint2D | null => {
    const image = previewImageRef.current;
    if (previewImageUrl && !image?.naturalWidth) return null;
    const rect = (image ?? previewBoxRef.current)?.getBoundingClientRect();
    if (!rect || rect.width < 4 || rect.height < 4) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePreviewPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isLocked) return;
    const pt = toNormPoint(e.clientX, e.clientY);
    if (!pt) return;
    dragAnchorRef.current = pt;
    if (toolMode === "lasso") setLassoPoints([pt]);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePreviewPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const anchor = dragAnchorRef.current;
    if (!anchor || isLocked) return;
    const pt = toNormPoint(e.clientX, e.clientY);
    if (!pt) return;
    if (toolMode === "marquee") {
      setRegion(
        clampRegionRect({
          x: Math.min(anchor.x, pt.x),
          y: Math.min(anchor.y, pt.y),
          width: Math.max(0.1, Math.abs(pt.x - anchor.x)),
          height: Math.max(0.1, Math.abs(pt.y - anchor.y)),
        }),
      );
    } else {
      setLassoPoints((prev) => (prev.length >= 64 ? prev : [...prev, pt]));
    }
  };

  const handlePreviewPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragAnchorRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const updateRegionField = (field: keyof NormalizedRegionRect, pctValue: number) => {
    setRegion((prev) => clampRegionRect({ ...prev, [field]: pctValue / 100 }));
  };

  const handleRunInpaint = () => {
    const useLasso = toolMode === "lasso" && lassoPoints.length >= 3;
    runRasterEdit(
      (prev, sourceBuffer) =>
        applyCutCanvasRegionEdit({
          doc: prev,
          cutId: cut.id,
          sourceBuffer,
          operation: "inpaint-region",
          region,
          ...(useLasso ? { lassoPoints } : {}),
          instructionKo: instructionKo.trim() || "선택 영역 디테일과 광원 보정",
        }).nextDocument,
      `${cut.sceneTitle}의 선택 영역만 부분 재생성했어요(바깥 영역 보존).`,
    );
  };

  const lassoPolygonSvg = lassoPoints.map((p) => `${(p.x * 100).toFixed(1)},${(p.y * 100).toFixed(1)}`).join(" ");

  return (
    <section
      ref={sectionRef}
      aria-label={`${cut.sceneTitle} 부분 편집 및 선화 채색`}
      data-testid={`story-cut-quick-edit-drawer-${cut.id}`}
      className="space-y-3 rounded-xl border border-accent/45 bg-panel p-3 text-xs [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-bold text-fg">{cut.sceneTitle} · 부분 편집</h4>
          <span className="rounded-md bg-card px-2 py-0.5 text-fg-2">드래그 영역 · M 사각 · L 올가미 · F 반전</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StoryCutPsdExportButton document={document} cut={cut} inkThreshold={inkThreshold} disabled={isLocked} />
          {canRestorePrevious ? (
            <button
              type="button"
              data-testid={`story-cut-restore-source-btn-${cut.id}`}
              disabled={isLocked}
              onClick={() => runEdit((prev) => restorePreviousCutImage(prev, cut.id), resolveJosa(`${cut.sceneTitle}을(를) 직전 이미지 상태로 되돌렸어요.`))}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <RotateCcw className="size-3.5 text-accent" aria-hidden="true" />
              <span>직전 원본 복원</span>
            </button>
          ) : null}
          <button type="button" onClick={close} className={`${BTN} border-line bg-card text-fg-2 hover:bg-raised hover:text-fg`}>
            닫기
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`story-mask-tool-marquee-${cut.id}`}
          aria-pressed={toolMode === "marquee"}
          onClick={() => setToolMode("marquee")}
          className={`${BTN} ${toolMode === "marquee" ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}
        >
          <SquareDashed className="size-3.5" aria-hidden="true" />
          <span>사각 선택 (M)</span>
        </button>
        <button
          type="button"
          data-testid={`story-mask-tool-lasso-${cut.id}`}
          aria-pressed={toolMode === "lasso"}
          onClick={() => setToolMode("lasso")}
          className={`${BTN} ${toolMode === "lasso" ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}
        >
          <Lasso className="size-3.5" aria-hidden="true" />
          <span>자유 올가미 (L)</span>
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        <div
          ref={previewBoxRef}
          data-testid={`story-region-preview-box-${cut.id}`}
          onPointerDown={handlePreviewPointerDown}
          onPointerMove={handlePreviewPointerMove}
          onPointerUp={handlePreviewPointerUp}
          onPointerCancel={handlePreviewPointerUp}
          className="relative w-full self-start cursor-crosshair touch-none overflow-hidden rounded-xl bg-card outline outline-line select-none"
        >
          {previewImageUrl ? (
            <img ref={previewImageRef} src={previewImageUrl} alt={`${cut.sceneTitle} 영역 선택 미리보기`} draggable={false} className="pointer-events-none block h-auto w-full" />
          ) : (
            <div className="flex aspect-[3/4] items-center justify-center p-3 text-center text-fg-3">
              손그림·생성 이미지가 없어도 기본 구도 위에 바로 채색·생성해요
            </div>
          )}
          {toolMode === "lasso" && lassoPoints.length >= 2 ? (
            <svg data-testid={`story-lasso-overlay-${cut.id}`} viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
              <polygon points={lassoPolygonSvg} fill="var(--color-accent)" fillOpacity={0.26} stroke="var(--color-accent)" strokeWidth={1.6} strokeDasharray="3 2" />
            </svg>
          ) : (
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
          )}
        </div>

        <div className="space-y-2.5">
          <details className="rounded-lg border border-line bg-card p-2">
            <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 px-1 font-semibold text-fg-2 hover:text-fg">
              <span>영역 수치 미세 조정</span>
              <span className="tabular-nums text-fg">{Math.round(region.width * 100)}×{Math.round(region.height * 100)}%</span>
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-line pt-2">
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
                    disabled={isLocked}
                    aria-label={`${cut.sceneTitle} ${label}`}
                    value={val}
                    onChange={(e) => updateRegionField(key, Number(e.target.value))}
                    className="min-h-11 w-full accent-accent"
                  />
                </label>
              ))}
            </div>
          </details>

          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              data-testid={`story-region-inpaint-input-${cut.id}`}
              disabled={isLocked}
              value={instructionKo}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleRunInpaint();
                }
              }}
              onChange={(e) => setInstructionKo(e.target.value)}
              placeholder="선택 영역 수정 지시 (예: 은빛 회중시계 추가, 눈빛 강조)"
              aria-label={`${cut.sceneTitle} 선택 영역 수정 지시`}
              className="min-h-11 min-w-[12rem] flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
            />
            <button type="button" data-testid={`story-region-inpaint-btn-${cut.id}`} disabled={isLocked} onClick={handleRunInpaint} className={`${BTN} border-accent bg-accent text-on-accent`}>
              <Wand2 className="size-3.5" aria-hidden="true" />
              <span>선택 영역 다시 그리기</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
            <button
              type="button"
              data-testid={`story-cut-remove-bg-btn-${cut.id}`}
              disabled={isLocked}
              onClick={() =>
                runRasterEdit(
                  (prev, sourceBuffer) => applyCutCanvasRegionEdit({ doc: prev, cutId: cut.id, sourceBuffer, operation: "remove-bg" }).nextDocument,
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
              disabled={isLocked}
              onClick={() =>
                runRasterEdit(
                  (prev, sourceBuffer) => applyCutCanvasRegionEdit({ doc: prev, cutId: cut.id, sourceBuffer, operation: "keep-bg-only" }).nextDocument,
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
              data-testid={`story-cut-closeup-crop-btn-${cut.id}`}
              disabled={isLocked}
              onClick={() =>
                runRasterEdit(
                  (prev, sourceBuffer) => applyCutCanvasRegionEdit({ doc: prev, cutId: cut.id, sourceBuffer, operation: "closeup-crop", region }).nextDocument,
                  `${cut.sceneTitle}의 선택 영역을 클로즈업으로 확대했어요.`,
                )
              }
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <ZoomIn className="size-3.5 text-accent" aria-hidden="true" />
              <span>선택 클로즈업</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-flip-h-btn-${cut.id}`}
              disabled={isLocked}
              onClick={() =>
                runRasterEdit(
                  (prev, sourceBuffer) => applyCutCanvasRegionEdit({ doc: prev, cutId: cut.id, sourceBuffer, operation: "flip-h" }).nextDocument,
                  resolveJosa(`${cut.sceneTitle}을(를) 좌우 반전했어요.`),
                )
              }
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <FlipHorizontal2 className="size-3.5 text-accent" aria-hidden="true" />
              <span>좌우 반전 (F)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
            <label className="inline-flex min-h-11 items-center gap-2 text-fg-2">
              <span>선화 감도</span>
              <input
                type="range"
                min={32}
                max={200}
                step={8}
                disabled={isLocked}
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
              disabled={isLocked}
              onClick={() =>
                runRasterEdit(
                  (prev, sourceBuffer) => colorizeCutLineartOnDevice(prev, cut.id, { inkThreshold, sourceBuffer }),
                  `${cut.sceneTitle} 선화에 인물 팔레트·조명 셀 채색을 바로 입혔어요.`, true,
                )
              }
              className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
            >
              <Paintbrush className="size-3.5" aria-hidden="true" />
              <span>이 컷 선화 즉시 채색</span>
            </button>
          </div>

          <StoryCutNprBakeControls cut={cut} region={region} disabled={isLocked} onBake={runRasterEdit} />
          <StoryCutRevisionDiffBar document={document} cut={cut} disabled={isLocked} onRunRasterEdit={runRasterEdit} />
        </div>
      </div>
    </section>
  );
}
