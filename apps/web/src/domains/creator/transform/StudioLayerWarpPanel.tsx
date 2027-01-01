import { Columns2, Grid3X3, Image as ImageIcon, Layers, MoveDiagonal2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import type { StudioLiveCanvasBridgeValue } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import type { ImageEl } from "../studio-element-model";
import { isPageReviewLocked } from "../studio-page-review";
import { StudioOnCanvasMeshWarpOverlay } from "./StudioOnCanvasMeshWarpOverlay";
import { createIdentityCornerPinQuad } from "./studio-corner-pin-transform";
import {
  editableWarpImages, planLayerWarp, warpBounds, warpShapeState, WarpSizeError,
  type WarpGeometry, type WarpShape,
} from "./studio-layer-warp";
import { paintWarpPreview, readWarpPreview, renderWarpEdits } from "./studio-layer-warp-browser";
import { createRasterMeshLattice } from "./studio-raster-mesh-transform";

export interface StudioLayerWarpPanelProps {
  readonly canvas: StudioLiveCanvasBridgeValue | null;
  readonly onCancel: () => void;
  readonly onActivity: (message: string) => void;
  readonly onClose?: (() => void) | undefined;
}

const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 motion-reduce:transition-none";

export function StudioLayerWarpPanel(props: StudioLayerWarpPanelProps) {
  const { canvas, onCancel, onClose } = props;
  const bt = useBilingual("StudioLayerWarpPanel");
  const page = canvas?.pages.find((item) => item.id === canvas.currentPageId);
  const images = useMemo(() => page ? editableWarpImages(page) : [], [page]);
  if (!canvas || !page || canvas.warp?.readOnly || isPageReviewLocked(page.review) || !images.length) {
    const message = !page
      ? bt("원고를 열어 그림 레이어를 선택해 주세요.", "Open a page and select an image layer.")
      : canvas?.warp?.readOnly || isPageReviewLocked(page.review)
        ? bt("지금은 원고를 수정할 수 없어요. 편집 잠금과 녹화 상태를 확인해 주세요.", "This page is read-only. Check editing locks and recording.")
        : bt("변형할 그림이 없어요. 그림 레이어를 추가하거나 숨김과 잠금을 풀어 주세요.", "Add a still image or unhide and unlock an image layer.");
    return (
      <div className="space-y-3 px-2 py-6 text-center text-sm text-fg [word-break:keep-all]">
        <ActionIcon icon={ImageIcon} glyph="transform" size={36} className="mx-auto" />
        <p role="status">{message}</p>
        <button type="button" onClick={onClose ?? onCancel} className={cn(button, "border border-line bg-card")}>
          {onClose ? bt("원고로 돌아가기", "Back to page") : bt("도구 목록으로", "Back to tools")}
        </button>
      </div>
    );
  }
  return (
    <WarpSelection key={JSON.stringify([canvas.projectId, page.id, canvas.warp?.selectedIds])}
      {...props} canvas={canvas} images={images} />
  );
}

type ConnectedProps = StudioLayerWarpPanelProps & { canvas: StudioLiveCanvasBridgeValue; images: readonly ImageEl[] };

function WarpSelection({ images, ...props }: ConnectedProps) {
  const bt = useBilingual("StudioLayerWarpPanel");
  const [ids, setIds] = useState(() => {
    const selected = props.canvas.warp?.selectedIds ?? [];
    return new Set(selected.length || images.length !== 1 ? selected : images.map((el) => el.id));
  });
  const layers = useMemo(() => images.filter((el) => ids.has(el.id)), [ids, images]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const title = (el: ImageEl, index: number) => el.name?.trim() || bt(`그림 ${index + 1}`, `Image ${index + 1}`);
  const label = layers.length === 1 && layers[0]
    ? title(layers[0], images.indexOf(layers[0]))
    : bt(`레이어 ${layers.length}개 선택`, `${layers.length} layers selected`);
  return (
    <section className="mx-auto max-w-xl space-y-3 text-sm text-fg [word-break:keep-all]" data-studio-layer-warp="">
      {images.length === 1 && layers.length ? (
        <p className="flex items-center gap-2 font-medium [overflow-wrap:anywhere]">
          <ActionIcon icon={Layers} size={22} /> {label}
        </p>
      ) : (
        <details open={pickerOpen || layers.length === 0}
          onToggle={(event) => setPickerOpen(event.currentTarget.open)} className="rounded-xl border border-line bg-panel">
          <summary className="min-h-11 cursor-pointer px-3 py-3 font-medium [overflow-wrap:anywhere]">
            {layers.length ? label : bt("변형할 그림 선택", "Choose layers to warp")}
          </summary>
          <div role="group" aria-label={bt("그림 레이어", "Image layers")} className="max-h-44 overflow-y-auto border-t border-line">
            {images.map((el, index) => (
              <label key={el.id} className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-raised">
                <input type="checkbox" checked={ids.has(el.id)} className="size-4 shrink-0 accent-accent"
                  onChange={() => setIds((previous) => {
                    const next = new Set(previous);
                    if (next.has(el.id)) next.delete(el.id);
                    else next.add(el.id);
                    return next;
                  })} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{title(el, index)}</span>
              </label>
            ))}
          </div>
        </details>
      )}
      {layers.length ? (
        <WarpEditor {...props} images={layers} key={JSON.stringify(layers.map((el) => [el.id, el.x, el.y, el.width, el.height]))} />
      ) : (
        <p className="text-xs text-fg-2">{bt("함께 움직일 그림을 하나 이상 골라 주세요.", "Choose one or more images to move together.")}</p>
      )}
    </section>
  );
}

type Preview = ({ source: ImageData } | { error: string }) & { images: readonly ImageEl[] };

function WarpEditor({ canvas, images, onClose, onActivity, onCancel }: ConnectedProps) {
  const bt = useBilingual("StudioLayerWarpPanel");
  const bounds = useMemo(() => warpBounds(images), [images]);
  const grid = useMemo(() => ({
    width: Math.max(2, Math.round(bounds.width)), height: Math.max(2, Math.round(bounds.height)),
  }), [bounds]);
  const [mode, setMode] = useState<WarpShape["mode"]>("mesh");
  const [lattice, setLattice] = useState(() => createRasterMeshLattice(grid.width, grid.height, 3, 3));
  const [quad, setQuad] = useState(() => createIdentityCornerPinQuad(grid.width, grid.height));
  const [loadedPreview, setPreview] = useState<Preview | null>(null);
  const preview = loadedPreview?.images === images ? loadedPreview : null;
  const [retry, setRetry] = useState(0);
  const [original, setOriginal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [paintFailed, setPaintFailed] = useState(false);
  const [width, setWidth] = useState(300);
  const drawing = useRef<HTMLCanvasElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const latest = useRef(canvas);
  const geometry = useMemo<WarpGeometry>(() => ({
    bounds, grid, shape: mode === "mesh" ? { mode, lattice } : { mode, quad },
  }), [bounds, grid, mode, lattice, quad]);
  const state = warpShapeState(geometry.shape, grid);

  useLayoutEffect(() => { latest.current = canvas; }, [canvas]);
  useLayoutEffect(() => () => active.current?.abort(), []);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node) return;
    const measure = () => { if (node.clientWidth) setWidth(node.clientWidth); };
    measure();
    if (!globalThis.ResizeObserver) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const failure = useCallback((error: unknown) => error instanceof WarpSizeError
    ? bt("한 번에 변형하기 어려운 크기예요. 그림 크기나 선택 범위를 줄여 주세요.", "Try a smaller image or select fewer layers.")
    : bt("그림을 처리하지 못했어요. 원본을 확인하고 다시 시도해 주세요.", "Could not process the image. Check the source and try again."), [bt]);

  useEffect(() => {
    const controller = new AbortController();
    setPreview(null);
    readWarpPreview(images, bounds, controller.signal).then((source) => {
      if (!controller.signal.aborted) setPreview({ source, images });
    }, (error: unknown) => {
      if (!controller.signal.aborted) setPreview({ error: failure(error), images });
    });
    return () => controller.abort();
  }, [images, bounds, retry, failure]);

  useLayoutEffect(() => {
    if (!drawing.current || !preview || !("source" in preview)) return;
    try {
      paintWarpPreview(drawing.current, preview.source, geometry, !original && state === "ready");
      setPaintFailed(false);
    } catch {
      setPaintFailed(true);
    }
  }, [preview, geometry, original, state]);

  function reset() {
    setOriginal(false);
    setNotice("");
    if (mode === "mesh") setLattice(createRasterMeshLattice(grid.width, grid.height, 3, 3));
    else setQuad(createIdentityCornerPinQuad(grid.width, grid.height));
  }

  const canApply = Boolean(preview && "source" in preview) && !paintFailed && state === "ready" && !original;
  async function apply() {
    if (!canApply || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice("");
    try {
      canvas.settlePendingFill?.();
      const edits = await renderWarpEdits(images, geometry, controller.signal);
      if (controller.signal.aborted) return;
      if (!edits.length) {
        setNotice(bt("바뀐 픽셀이 없어요. 점을 더 움직여 보세요.", "No pixels changed. Move a point further."));
        return;
      }
      const target = latest.current;
      const pages = target.readPages?.() ?? target.pages;
      const current = pages.find((item) => item.id === canvas.currentPageId);
      const same = current && target.projectId === canvas.projectId && target.currentPageId === canvas.currentPageId
        && !target.warp?.readOnly && target.warp?.scope === canvas.warp?.scope
        && images.every((image) => current.elements.includes(image));
      const next = same && planLayerWarp(pages, canvas.currentPageId, edits, bt("변형 전 원본", "Original before warp"));
      if (!next || !target.commitPages(next)) {
        setNotice(bt("원고가 바뀌었거나 잠겼어요. 레이어를 다시 확인해 주세요.", "The page changed or is locked. Check the layers and try again."));
        return;
      }
      reset();
      onActivity(bt(`그림 ${edits.length}개를 변형했어요. 한 번에 실행 취소할 수 있어요.`, `Warped ${edits.length} layer(s). Undo once to revert.`));
      onClose?.();
    } catch (error) {
      if (!controller.signal.aborted) setNotice(failure(error));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const scale = Math.min(Math.max(1, width - 80) / (grid.width - 1), 284 / (grid.height - 1));
  const displayW = (grid.width - 1) * scale;
  const displayH = (grid.height - 1) * scale;
  const frame = { leftPx: (width - displayW) / 2 - 1, topPx: 44, widthPx: displayW, heightPx: displayH, zoomScale: scale };
  const message = paintFailed
    ? bt("미리보기를 그리지 못했어요. 초기화해 주세요.", "Cannot preview this shape. Reset to try again.")
    : state === "invalid"
      ? bt("점이 겹치지 않게 옮겨 주세요.", "Move the points apart to avoid folds.")
      : notice;
  const ready = preview && "source" in preview;

  return (
    <div ref={container} className="min-w-0 space-y-2" aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div className="flex gap-1 rounded-xl bg-raised p-1" role="group" aria-label={bt("변형 방식", "Warp mode")}>
          {(["mesh", "corner-pin"] as const).map((option) => (
            <button key={option} type="button" disabled={busy} aria-pressed={mode === option}
              onClick={() => { setOriginal(false); setMode(option); setNotice(""); }}
              className={cn(button, mode === option && "bg-card shadow-sm ring-1 ring-line")}>
              <ActionIcon icon={option === "mesh" ? Grid3X3 : MoveDiagonal2} glyph="transform" size={20} />
              {option === "mesh" ? bt("격자", "Mesh") : bt("원근", "Perspective")}
            </button>
          ))}
        </div>
        <button type="button" disabled={busy || !ready} aria-pressed={original} onClick={() => setOriginal(!original)}
          className={cn(button, original && "bg-accent/10 text-accent")}>
          <Columns2 size={16} aria-hidden />{original ? bt("변형 보기", "Preview") : bt("원본 보기", "Original")}
        </button>
      </div>
      {!preview ? <p role="status">{bt("그림을 불러오는 중…", "Loading artwork…")}</p>
        : "error" in preview ? (
          <div className="space-y-1">
            <p role="alert">{preview.error}</p>
            <button type="button" className={cn(button, "border border-line")} onClick={() => setRetry(retry + 1)}>
              {bt("다시 불러오기", "Retry")}
            </button>
          </div>
        ) : (
          <StudioOnCanvasMeshWarpOverlay mode={mode} frame={frame} targetLayerCount={images.length}
            preview={<canvas ref={drawing} className="pointer-events-none absolute" role="img" aria-label={bt("선택한 그림 미리보기", "Selected artwork preview")} />}
            showOriginal={original} lattice={lattice} cornerQuad={quad}
            onLatticeChange={(next) => { setOriginal(false); setLattice(next); setNotice(""); }}
            onCornerQuadChange={(next) => { setOriginal(false); setQuad(next); setNotice(""); }}
            busy={busy} applyDisabled={!canApply} onReset={reset} onApply={() => void apply()}
            onCancel={() => { active.current?.abort(); onCancel(); }}
            message={<p role="status" className={cn("min-h-5 text-xs leading-relaxed", message ? "text-bad" : "text-fg-2")}>
              {message || (original ? bt("변형 전 원본이에요.", "Original artwork.")
                : bt("점을 끌거나 방향키로 움직여 보세요.", "Drag a point or use the arrow keys."))}
            </p>}
          />
        )}
    </div>
  );
}
