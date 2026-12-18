import {
  createStudioFloatingSurfaceLayout,
  type StudioFloatingSurfaceConstraints,
  type StudioFloatingSurfaceLayout,
  type StudioFloatingSurfaceRect,
  type StudioFloatingSurfaceViewport,
} from "../inspector/floating-surface";
import type { StudioFloatingSurfaceLayoutOverride } from "../inspector/use-studio-floating-surface-layout";
import type { StudioShellFloatingSurfaceDefinition } from "./studio-shell-floating-layout";

export interface StudioShellCanvasBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 도킹 패널과 겹치는 캔버스 경계를 제외한다. */
export function excludeDockedStudioInspector(canvas: StudioShellCanvasBounds, inspector: StudioShellCanvasBounds | null,
  dock: string | null, detached: boolean): StudioShellCanvasBounds {
  if (!inspector || detached || inspector.right <= inspector.left || inspector.bottom <= inspector.top
    || inspector.top >= canvas.bottom || inspector.bottom <= canvas.top) return canvas;
  if (dock === "left") return { ...canvas, left: Math.max(canvas.left, inspector.right) };
  if (dock === "right") return { ...canvas, right: Math.min(canvas.right, inspector.left) };
  return canvas;
}

type StudioShellSafeViewportInput = {
  definition: StudioShellFloatingSurfaceDefinition;
  viewport: StudioFloatingSurfaceViewport;
  layout: StudioFloatingSurfaceLayout;
  layoutOverride: StudioFloatingSurfaceLayoutOverride;
};

export function needsStudioShellCanvasBounds({ definition, viewport, layout, layoutOverride }: StudioShellSafeViewportInput): boolean {
  return (definition.id === "offline-readiness" || definition.id === "collaboration")
    && viewport.width >= 1024 && layoutOverride === "none"
    && !layout.positionLocked && !layout.sizeLocked
    && layout.xRatio === definition.defaultLayout.xRatio && layout.yRatio === definition.defaultLayout.yRatio
    && layout.dock === definition.defaultLayout.dock;
}

/** 자동 배치는 표시 범위만 바꾼다. 저장 배치는 유지한다. */
export function resolveStudioShellDefaultSafeViewport(input: StudioShellSafeViewportInput & {
  canvas: StudioShellCanvasBounds | null;
  size: Readonly<{ width: number; height: number }>;
}): StudioFloatingSurfaceViewport {
  const { viewport, canvas, size } = input;
  if (!needsStudioShellCanvasBounds(input) || !canvas
    || ![canvas.left, canvas.top, canvas.right, canvas.bottom].every(Number.isFinite)) return viewport;
  const gap = 8;
  const left = Math.max(viewport.insetLeft ?? 0, canvas.left + gap);
  const top = Math.max(viewport.insetTop ?? 0, canvas.top + gap);
  const right = Math.min(viewport.width - (viewport.insetRight ?? 0), canvas.right - gap);
  const bottom = Math.min(viewport.height - (viewport.insetBottom ?? 0), canvas.bottom - gap);
  // 좁은 화면에서도 알림을 줄이지 않는다. 측정한 실물이 맞지 않으면 기존 표시 범위를 유지한다.
  if (!(size.width > 0 && size.height > 0) || right - left < size.width || bottom - top < size.height) return viewport;
  return { ...viewport, insetLeft: left, insetTop: top, insetRight: viewport.width - right, insetBottom: viewport.height - bottom };
}

/** 첫 사용자 조작 때 표시 위치를 기존 화면 비율로 저장한다. */
export function studioShellLayoutForUserControl(layout: StudioFloatingSurfaceLayout, viewport: StudioFloatingSurfaceViewport,
  displayViewport: StudioFloatingSurfaceViewport, constraints: StudioFloatingSurfaceConstraints, rect: StudioFloatingSurfaceRect): StudioFloatingSurfaceLayout {
  return displayViewport === viewport ? layout : createStudioFloatingSurfaceLayout(rect, viewport, constraints, {
    dock: "free", positionLocked: layout.positionLocked, sizeLocked: layout.sizeLocked,
  });
}

function numericDatasetValue(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** 사용자 배치 저장에 쓰는 전체 화면 기준이다. */
export function readStudioShellFloatingViewport(
  definition: StudioShellFloatingSurfaceDefinition,
  node: HTMLElement | null = null,
): StudioFloatingSurfaceViewport {
  const visual = typeof window === "undefined" ? null : window.visualViewport;
  const offsetLeft = visual?.offsetLeft ?? 0;
  const offsetTop = visual?.offsetTop ?? 0;
  const authoredDockLeft = definition.id === "drawing-options" ? numericDatasetValue(node?.dataset.studioDrawOptionsDockLeft) : null;
  const authoredDockRight = definition.id === "drawing-options" ? numericDatasetValue(node?.dataset.studioDrawOptionsDockRight) : null;
  return {
    width: offsetLeft + (visual?.width ?? globalThis.innerWidth ?? 1),
    height: offsetTop + (visual?.height ?? globalThis.innerHeight ?? 1),
    insetTop: offsetTop + definition.insetTop,
    insetRight: authoredDockRight === null ? definition.insetRight : authoredDockRight + definition.insetRight,
    insetBottom: definition.insetBottom,
    insetLeft: offsetLeft + (authoredDockLeft === null ? definition.insetLeft : authoredDockLeft + definition.insetLeft),
  };
}

/** border·scrollbar gutter를 제외한 실제 표시 영역을 화면 좌표로 읽는다. */
function clientBounds(element: HTMLElement): StudioShellCanvasBounds | null {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || element.clientWidth <= 0 || element.clientHeight <= 0) return null;
  const scaleX = element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1;
  const scaleY = element.offsetHeight > 0 ? rect.height / element.offsetHeight : 1;
  return { left: rect.left + element.clientLeft * scaleX, top: rect.top + element.clientTop * scaleY,
    right: rect.left + (element.clientLeft + element.clientWidth) * scaleX,
    bottom: rect.top + (element.clientTop + element.clientHeight) * scaleY };
}
const CLIPPED_OVERFLOW = /^(auto|scroll|hidden|clip|overlay)$/u;

function boundsEqual(a: StudioShellCanvasBounds | null, b: StudioShellCanvasBounds | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.left - b.left) < 0.25
    && Math.abs(a.top - b.top) < 0.25
    && Math.abs(a.right - b.right) < 0.25
    && Math.abs(a.bottom - b.bottom) < 0.25
  );
}

type CanvasBoundsListener = (bounds: StudioShellCanvasBounds | null) => void;
interface StudioShellCanvasBoundsOwner {
  readonly listeners: Set<CanvasBoundsListener>;
  bounds: StudioShellCanvasBounds | null;
  stop: () => void;
}
let sharedCanvasBounds: StudioShellCanvasBoundsOwner | null = null;

/** 동일 작업실의 플로팅 도구는 한 번 측정한 경계를 공유한다. */
export function observeStudioShellCanvasBounds(listener: CanvasBoundsListener): () => void {
  if (!sharedCanvasBounds) {
    const owner: StudioShellCanvasBoundsOwner = { listeners: new Set(), bounds: null, stop: () => undefined };
    owner.stop = measureStudioShellCanvasBounds((next) => {
      owner.bounds = next;
      for (const notify of [...owner.listeners]) {
        if (owner.listeners.has(notify)) notify(next);
      }
    });
    sharedCanvasBounds = owner;
  }
  const owner = sharedCanvasBounds;
  const notify: CanvasBoundsListener = (bounds) => listener(bounds);
  owner.listeners.add(notify);
  listener(owner.bounds);
  return () => {
    if (!owner.listeners.delete(notify) || owner.listeners.size > 0) return;
    if (sharedCanvasBounds === owner) sharedCanvasBounds = null;
    owner.stop();
  };
}

function measureStudioShellCanvasBounds(listener: CanvasBoundsListener): () => void {
  let observed = new Set<HTMLElement>();
  let observedEditor: HTMLElement | null = null;
  let lastBounds: StudioShellCanvasBounds | null = null;
  let hasNotified = false;
  let frame = 0;
  let active = true;
  const emit = (next: StudioShellCanvasBounds | null) => {
    if (hasNotified && boundsEqual(lastBounds, next)) return;
    hasNotified = true;
    lastBounds = next;
    listener(next);
  };
  const measure = () => {
    frame = 0;
    if (!active) return;
    const editor = document.querySelector<HTMLElement>('[data-studio-editor="true"]');
    if (!editor || editor.hasAttribute("inert") || editor.getAttribute("aria-hidden") === "true") {
      for (const previous of observed) resize?.unobserve(previous);
      observed.clear();
      emit(null);
      return;
    }
    if (editor !== observedEditor) {
      observedEditor = editor;
      mutation.disconnect();
      mutation.observe(editor, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-studio-inspector-dock", "data-studio-panel-detached", "inert", "aria-hidden"],
      });
    }
    const canvases = Array.from(editor.querySelectorAll<HTMLElement>("[data-studio-canvas-viewport]"));
    const inspector = editor.querySelector<HTMLElement>("#studio-inspector");
    const targets = new Set<HTMLElement>(canvases);
    if (inspector) targets.add(inspector);
    let canvas: HTMLElement | undefined;
    let bounds: StudioShellCanvasBounds | null = null;
    for (const candidate of canvases) {
      bounds = clientBounds(candidate);
      if (bounds) { canvas = candidate; break; }
    }
    if (bounds) for (let ancestor = canvas?.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      const clipX = CLIPPED_OVERFLOW.test(style.overflowX), clipY = CLIPPED_OVERFLOW.test(style.overflowY);
      if (!clipX && !clipY) continue;
      targets.add(ancestor);
      const clip = clientBounds(ancestor);
      if (!clip) { bounds = null; break; }
      bounds = { left: clipX ? Math.max(bounds.left, clip.left) : bounds.left,
        right: clipX ? Math.min(bounds.right, clip.right) : bounds.right,
        top: clipY ? Math.max(bounds.top, clip.top) : bounds.top,
        bottom: clipY ? Math.min(bounds.bottom, clip.bottom) : bounds.bottom };
    }
    for (const previous of observed) if (!targets.has(previous)) resize?.unobserve(previous);
    for (const target of targets) if (!observed.has(target)) resize?.observe(target);
    observed = targets;
    // 숨겨진 캔버스도 관찰해 재표시 때 갱신한다.
    const inspectorRect = inspector?.getBoundingClientRect();
    const dock = canvas?.closest("[data-studio-inspector-dock]")?.getAttribute("data-studio-inspector-dock") ?? null;
    emit(bounds ? excludeDockedStudioInspector(bounds, inspectorRect ?? null, dock,
      inspector?.dataset.studioPanelDetached === "true") : null);
  };
  const schedule = () => { if (active && !frame) frame = requestAnimationFrame(measure); };
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  const mutation = new MutationObserver(schedule);
  mutation.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-studio-inspector-dock", "data-studio-panel-detached", "inert", "aria-hidden"],
  });
  globalThis.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("scroll", schedule);
  measure();
  return () => {
    active = false;
    cancelAnimationFrame(frame); resize?.disconnect(); mutation.disconnect();
    globalThis.removeEventListener("resize", schedule);
    window.visualViewport?.removeEventListener("resize", schedule);
    window.visualViewport?.removeEventListener("scroll", schedule);
  };
}
