import { Layers2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type PropsWithChildren } from "react";
import { createPortal } from "react-dom";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { STUDIO_BG3D_CAPTURE_ASPECT_EPSILON, type StudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_SHOT_THUMBNAIL_SIZE, type StudioBg3dShotThumbnail } from "./studio-bg3d-shot-thumbnail-cache";
import { ActiveColorCanvas, ActiveFrame, type StageFramingSlot } from "./studio-stage-framing-slot";
import { hasSavedFraming } from "./useStageFramingNavigation";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface TraceCard {
  readonly shot: StudioBg3dShot;
  readonly label: string;
  readonly image: StudioBg3dShotThumbnail | undefined;
  readonly cache: { readonly remove: (id: string, url?: string) => void } | undefined;
}

interface TraceControls {
  readonly cards: readonly TraceCard[];
  readonly canShow: (source: { readonly id: string; readonly previewKey: string; readonly image: StudioBg3dShotThumbnail }) => boolean;
}

const RegisterColorCanvas = createContext<((canvas: HTMLCanvasElement | null) => void) | null>(null);
const RegisterFrame = createContext<((slot: StageFramingSlot | null) => void) | null>(null);

/** 편집기별로 도우미와 별도 포털에 있는 주 뷰의 DOM만 연결한다. 촬영 중에는 연결하지 않는다. */
export function StudioStageFramingTraceBoundary({ enabled, children }: PropsWithChildren<{ readonly enabled: boolean }>) {
  const [slot, register] = useState<StageFramingSlot | null>(null);
  const [canvas, registerCanvas] = useState<HTMLCanvasElement | null>(null);
  return (
    <RegisterFrame.Provider value={enabled ? register : null}>
      <RegisterColorCanvas.Provider value={enabled ? registerCanvas : null}>
        <ActiveColorCanvas.Provider value={enabled ? canvas : null}>
          <ActiveFrame.Provider value={enabled ? slot : null}>{children}</ActiveFrame.Provider>
        </ActiveColorCanvas.Provider>
      </RegisterColorCanvas.Provider>
    </RegisterFrame.Provider>
  );
}

/** 기존 안전 프레임과 같은 CSS 좌표를 쓴다. 카메라가 돌아가도 영역이 같으면 기준 이미지는 유지한다. */
export function StudioStageFramingTraceFrame({ frame, colorCanvas }: {
  readonly frame: StudioBg3dCaptureFrame;
  readonly colorCanvas?: HTMLCanvasElement | null;
}) {
  const registerCanvas = useContext(RegisterColorCanvas);
  useLayoutEffect(() => {
    if (!registerCanvas || !colorCanvas) return;
    registerCanvas(colorCanvas);
    return () => registerCanvas(null);
  }, [registerCanvas, colorCanvas]);
  const register = useContext(RegisterFrame);
  const { x, y, width, height, aspectRatio, followsViewport } = frame;
  const setFrame = useCallback((element: HTMLDivElement | null) => {
    register?.(element ? { element, width, height, aspectRatio, followsViewport } : null);
  }, [register, width, height, aspectRatio, followsViewport]);
  if (!register || ![x, y, width, height, aspectRatio].every(Number.isFinite)
    || x < 0 || y < 0 || width <= 0 || height <= 0 || aspectRatio <= 0) return null;
  return (
    <div key={[x, y, width, height].join(",")} ref={setFrame} aria-hidden="true"
      className="pointer-events-none absolute z-[1] overflow-hidden select-none" data-testid="stage-framing-trace-frame"
      style={{ left: x, top: y, width, height }} />
  );
}

/** 비율이 고정된 컷은 원본 비율도 검사한다. 작은 PNG의 짧은 변에는 반올림 오차만 허용한다. */
function traceChoice({ shot, image, label, cache }: TraceCard, ratio: number) {
  const id = shot.id;
  if (!hasSavedFraming(shot)) return { id, label, reason: "camera" } as const;
  const previewKey = stageFramingPreviewKey(shot);
  if (!image || image.stale || !image.url.startsWith("blob:") || ![id, previewKey].includes(image.shotId)
    || ![image.width, image.height].every(size => Number.isInteger(size) && size > 0 && size <= STUDIO_BG3D_SHOT_THUMBNAIL_SIZE)) {
    return { id, label, reason: "missing" } as const;
  }
  const savedRatio = shot.output?.exportAspectRatio;
  const shortEdgeError = ratio >= 1 ? Math.abs(image.height - image.width / ratio) : Math.abs(image.width - image.height * ratio);
  if ((savedRatio != null && (!Number.isFinite(savedRatio) || Math.abs(savedRatio - ratio) > STUDIO_BG3D_CAPTURE_ASPECT_EPSILON))
    || shortEdgeError > 0.5 + STUDIO_BG3D_CAPTURE_ASPECT_EPSILON) {
    return { id, label, reason: "ratio" } as const;
  }
  return { id, label, reason: null, image, cache, previewKey, key: JSON.stringify([previewKey, image.shotId, image.url]) } as const;
}

function TraceImage({ image, ready, onReady, onInvalid }: {
  readonly image: StudioBg3dShotThumbnail;
  readonly ready: boolean;
  readonly onReady: () => void;
  readonly onInvalid: () => void;
}) {
  return (
    <img data-testid="stage-framing-trace-overlay" src={image.url} alt="" draggable={false} aria-hidden="true"
      className="pointer-events-none block h-full w-full select-none object-contain" style={{ opacity: ready ? 0.26 : 0 }}
      onLoad={({ currentTarget }) => {
        if (currentTarget.naturalWidth !== image.width || currentTarget.naturalHeight !== image.height) onInvalid();
        else onReady();
      }}
      onError={onInvalid} />
  );
}

export function StudioStageFramingTrace({ cards, canShow, ratio }: TraceControls & { readonly ratio?: number | null }) {
  const slot = useContext(ActiveFrame);
  if (!slot || (ratio === null && !slot.followsViewport)
    || (ratio != null && (!Number.isFinite(ratio) || slot.followsViewport
      || Math.abs(ratio - slot.aspectRatio) > STUDIO_BG3D_CAPTURE_ASPECT_EPSILON))) return null;
  return <TracePicker cards={cards} slot={slot} canShow={canShow} />;
}

function TracePicker({ cards, slot, canShow }: TraceControls & { readonly slot: StageFramingSlot }) {
  // 선택 직후와 이미지 로딩 직후 모두 가변 호스트에서 원고와 캐시의 동일성을 다시 확인한다.
  const bt = useBilingual("StudioStageFramingTrace");
  const hint = useId();
  const select = useRef<HTMLSelectElement>(null);
  const [selection, setSelection] = useState<{ slot: StageFramingSlot; key: string; ready: boolean } | null>(null);
  const choices = cards.map(card => traceChoice(card, slot.aspectRatio));
  const selected = selection && selection.slot === slot ? choices.find(item => !item.reason && item.key === selection.key) : undefined;
  const active = selected?.reason === null && canShow(selected) ? selected : undefined;
  // 삭제·캐시 교체·화면 변경을 되돌려도 폐기한 URL을 다시 사용하지 않는다.
  if (selection && !active) setSelection(null);
  const canCompare = choices.some(item => !item.reason);
  const hasMismatch = choices.some(item => item.reason === "ratio");
  useEffect(() => {
    if (!selection) return;
    const clear = () => setSelection(null);
    const onVisibility = () => { if (document.hidden) clear(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", clear);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", clear);
    };
  }, [selection]);
  if (choices.every(item => item.reason === "camera")) return null;
  const stop = () => {
    setSelection(null);
    select.current?.focus({ preventScroll: true });
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
          <Layers2 size={15} className="shrink-0" aria-hidden />
          {bt("구도 겹쳐 보기", "Overlay framing")}
          <select ref={select} data-testid="stage-framing-trace-select" aria-describedby={hint} value={active?.id ?? ""}
            disabled={!canCompare} className={cn("min-h-11 min-w-11 flex-1 truncate rounded-lg border border-line bg-card px-2 text-xs text-fg", STUDIO_FOCUS_RING)}
            onChange={event => {
              const choice = choices.find(item => item.id === event.currentTarget.value);
              setSelection(choice?.reason === null && !document.hidden && slot.element.isConnected && canShow(choice)
                ? { key: choice.key, slot, ready: false } : null);
            }}>
            <option value="">{bt("끄기", "Off")}</option>
            {choices.map(item => {
              const note = item.reason === "ratio" ? bt("비율 다름", "Different ratio")
                : item.reason === "missing" ? bt("미리보기 없음", "No preview")
                : item.reason === "camera" ? bt("구도 없음", "No camera") : "";
              return <option key={item.id} value={item.id} disabled={!!note}>{note ? item.label + " · " + note : item.label}</option>;
            })}
          </select>
        </label>
        {active && <button type="button" data-testid="stage-framing-trace-off" aria-label={bt("겹쳐 보기 끄기", "Turn off overlay")}
          onClick={stop} className={cn("grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg hover:bg-raised", STUDIO_FOCUS_RING)}>
          <X size={16} aria-hidden />
        </button>}
      </div>
      <p id={hint} className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]" aria-live="polite">
        {canCompare ? bt("비교용 미리보기는 원고에 들어가지 않아요.", "The reference preview stays out of your artwork.")
          : hasMismatch ? bt("현재 삽입 비율과 맞는 미리보기가 없어요.", "No preview matches the current crop.")
          : bt("대화 컷을 불러오거나 현재 구도를 저장해 미리보기를 만드세요.", "Recall a dialogue shot or save the current framing to make a preview.")}
      </p>
      {active && selection && createPortal(
        <TraceImage key={active.key} image={active.image} ready={selection.ready}
          onReady={() => setSelection(previous => previous === selection ? { ...selection, ready: true } : previous)}
          onInvalid={() => {
            setSelection(previous => previous === selection ? null : previous);
            if (canShow(active)) active.cache?.remove(active.image.shotId, active.image.url);
          }} />, slot.element,
      )}
    </div>
  );
}
