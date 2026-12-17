import { Check, Download, Eraser, PenLine, Undo2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import {
  clearHomeDemoStrokes,
  createSampleDemoStroke,
  enqueueHomeDemoWrite,
  loadHomeDemoStrokes,
  MAX_DEMO_STROKES,
  mergeStrokesById,
  MAX_POINTS_PER_STROKE,
  probeHomeDemoPersistence,
  saveHomeDemoStrokes,
  type SketchPigmentId,
  type SketchPoint,
  type SketchStroke,
} from "./home-demo-persistence";
import {
  capturePointerSafely,
  homeSketchPng,
  PAD_HEIGHT,
  PAD_WIDTH,
  renderStrokesToCanvas,
  resolveRelativeCanvasPoint,
} from "./home-sketch-pad-canvas";
import "./home-identity-proof.css";

type PersistenceState = "pending" | "yes" | "no";

/** 먹과 두 별색(주황·군청). 예전에 저장한 에메랄드 선도 그대로 그린다. */
const PIGMENT_SWATCHES: readonly {
  readonly id: SketchPigmentId;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "ink", ko: "먹", en: "Ink" },
  { id: "vermilion", ko: "주황", en: "Orange" },
  { id: "cobalt", ko: "군청", en: "Ultramarine" },
] as const;

/** 유령 선: 처음 온 사람에게 글 대신 첫 획을 한 번 그어 보인다(viewBox는 패드와 같은 비율). */
const GHOST_PATH = "M52 168C92 98 128 74 162 104S226 170 268 72";

/**
 * 공개 홈(/)의 바로 그려 보는 칸. 손·펜·마우스 어느 것이든 닿는 순간 먹선이 나온다.
 * 선 굵기는 긋는 빠르기를 따라 변하고(천천히 = 굵게), 색 셋·지우기·PNG 받기만 둔다.
 */
export function HomeTenSecondProofStrip({ ghost = true }: { readonly ghost?: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeTenSecondProofStrip");
  const [persistenceState, setPersistenceState] = useState<PersistenceState>("pending");
  const [strokes, setStrokes] = useState<readonly SketchStroke[]>([]);
  const [activePigment, setActivePigment] = useState<SketchPigmentId>("ink");
  const [savedFlag, setSavedFlag] = useState<boolean>(false);
  const [saveFailed, setSaveFailed] = useState<boolean>(false);
  const [drawing, setDrawing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const clearRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef<HTMLButtonElement>(null);
  const focusAfterSwap = useRef<"clear" | "restore" | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const activePointsRef = useRef<SketchPoint[]>([]);
  const operation = useRef({ write: 0, download: 0 });

  const pendingInk = useRef<readonly SketchStroke[]>([]);
  const [exportState, setExportState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [cleared, setCleared] = useState<readonly SketchStroke[] | null>(null);

  const persistStrokes = useCallback((next: readonly SketchStroke[]) => {
    const seq = ++operation.current.write;
    const task = enqueueHomeDemoWrite((factory) =>
      next.length ? saveHomeDemoStrokes(next, factory) : clearHomeDemoStrokes(factory),
    );
    void task.then((ok) => {
      if (seq !== operation.current.write) return;
      setSavedFlag(ok && next.length > 0);
      setSaveFailed(!ok);
    });
  }, []);

  useEffect(() => {
    let active = true;
    const current = operation.current;
    void probeHomeDemoPersistence().then(async (probe) => {
      if (!active) return;
      if (!probe.supported) {
        pendingInk.current = [];
        setPersistenceState("no");
        return;
      }
      const restored = await loadHomeDemoStrokes();
      if (!active) return;
      const early = pendingInk.current;
      pendingInk.current = [];
      const merged = mergeStrokesById(restored, early);
      setStrokes(merged);
      setSavedFlag(early.length === 0 && restored.length > 0);
      setSaveFailed(false);
      setPersistenceState("yes");
      if (early.length) persistStrokes(merged);
    });
    return () => {
      active = false;
      current.write++;
      current.download++;
      const unsaved = pendingInk.current;
      if (unsaved.length) void enqueueHomeDemoWrite((factory) => saveHomeDemoStrokes(unsaved, factory));
    };
  }, [persistStrokes]);

  useEffect(() => {
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current, activePigment);
  }, [activePigment, strokes]);

  // 지우기와 되돌리기는 같은 자리를 번갈아 쓴다. 누른 단추가 사라져도 초점은 그 자리에 남긴다.
  useEffect(() => {
    const target = focusAfterSwap.current === "restore" ? restoreRef.current : focusAfterSwap.current === "clear" ? clearRef.current : null;
    focusAfterSwap.current = null;
    target?.focus({ preventScroll: true });
  }, [cleared]);

  const applyStrokes = (next: readonly SketchStroke[]) => {
    operation.current.download++;
    setExportState("idle");
    if (next.length) setCleared(null);
    setStrokes(next);
    setSavedFlag(false);
    setSaveFailed(false);
    if (persistenceState === "pending") pendingInk.current = next;
    if (persistenceState === "yes") persistStrokes(next);
  };

  const downloadInk = async () => {
    const source = canvasRef.current;
    if (!source || strokes.length === 0 || exportState === "saving") return;
    const seq = ++operation.current.download;
    setExportState("saving");
    try {
      const blob = await homeSketchPng(source, strokes);
      if (operation.current.download !== seq || !source.isConnected) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download = "toonstudio-sketch.png";
        link.hidden = true;
        document.body.appendChild(link);
        link.click();
        setExportState("saved");
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      if (operation.current.download === seq) setExportState("error");
    }
  };

  const commitNewStroke = (points: readonly SketchPoint[]) => {
    if (points.length === 0) return;
    const nonce = Math.random().toString(36).slice(2, 7);
    const nextStroke: SketchStroke = {
      id: `stroke-${Date.now()}-${strokes.length}-${nonce}`,
      pigment: activePigment,
      points: points.slice(0, MAX_POINTS_PER_STROKE),
    };
    applyStrokes([...strokes, nextStroke].slice(-MAX_DEMO_STROKES));
  };

  const finishActivePointer = () => {
    pointerIdRef.current = null;
    setDrawing(false);
    const finished = activePointsRef.current;
    activePointsRef.current = [];
    commitNewStroke(finished);
  };

  const handleSwatchKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = PIGMENT_SWATCHES.findIndex((item) => item.id === activePigment);
    const count = PIGMENT_SWATCHES.length;
    const nextIndex = event.key === "ArrowRight" || event.key === "ArrowDown" ? (currentIndex + 1) % count
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (currentIndex - 1 + count) % count
        : event.key === "Home" ? 0
          : event.key === "End" ? count - 1
            : null;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = PIGMENT_SWATCHES[nextIndex];
    if (!target) return;
    setActivePigment(target.id);
    swatchRefs.current[nextIndex]?.focus();
  };

  const handlePadPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current !== null || event.isPrimary === false || event.button !== 0) return;
    event.preventDefault();
    pointerIdRef.current = event.pointerId;
    setDrawing(true);
    capturePointerSafely(event.currentTarget, event.pointerId);
    activePointsRef.current = [resolveRelativeCanvasPoint(event)];
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current, activePigment);
  };

  const handlePadPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current === null || event.pointerId !== pointerIdRef.current) return;
    if (event.buttons === 0) {
      finishActivePointer();
      return;
    }
    if (activePointsRef.current.length < MAX_POINTS_PER_STROKE) {
      activePointsRef.current.push(resolveRelativeCanvasPoint(event));
    }
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current, activePigment);
  };

  const handlePadPointerFinish = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current === null || event.pointerId !== pointerIdRef.current) return;
    finishActivePointer();
  };

  const handleAddSampleStroke = () => {
    applyStrokes([...strokes, createSampleDemoStroke(strokes.length, activePigment)].slice(-MAX_DEMO_STROKES));
  };

  const handleClearPad = () => {
    if (strokes.length === 0 && !saveFailed) return;
    pointerIdRef.current = null;
    activePointsRef.current = [];
    setSavedFlag(false);
    if (strokes.length) {
      focusAfterSwap.current = "restore";
      setCleared(strokes);
    }
    applyStrokes([]);
  };

  const restore = () => {
    if (!cleared) return;
    focusAfterSwap.current = "clear";
    applyStrokes(mergeStrokesById(cleared, strokes));
  };

  // 글은 문제가 있을 때만 보인다(데이터가 남지 않음·저장 실패). 잘 남았다는 소식은 화면 읽기에만 알린다.
  const problem = saveFailed
    ? bi("이 브라우저에 저장하지 못했어요", "Couldn't save in this browser")
    : persistenceState === "no"
      ? bi("이 브라우저엔 남지 않아요", "This browser won't keep it")
      : null;
  const quiet = savedFlag ? bi("이 브라우저에 남았어요", "Kept in this browser") : "";
  const empty = strokes.length === 0 && !drawing;

  return (
    <div
      className="hip-pad-demo"
      data-proof-card="local-sketch"
      data-persistence={persistenceState}
      data-stroke-count={strokes.length}
      data-active-pigment={activePigment}
      data-drawing={drawing ? "true" : "false"}
    >
      <div className="hip-pad-frame">
        <canvas
          ref={canvasRef}
          className="hip-pad-canvas"
          width={PAD_WIDTH * 3}
          height={PAD_HEIGHT * 3}
          aria-label={bi("스케치 종이. 마우스나 펜으로 그려요. 키보드는 아래 예시 선 단추를 쓰세요.", "Sketch paper. Draw with a mouse or pen. With a keyboard, use the sample line button below.")}
          onPointerDown={handlePadPointerDown}
          onPointerMove={handlePadPointerMove}
          onPointerUp={handlePadPointerFinish}
          onPointerCancel={handlePadPointerFinish}
          onLostPointerCapture={handlePadPointerFinish}
        />
        {empty && (
          <svg className="hip-pad-ghost" data-ghost={ghost ? "draw" : "still"} viewBox={`0 0 ${PAD_WIDTH} ${PAD_HEIGHT}`} aria-hidden="true" focusable="false">
            <path d={GHOST_PATH} pathLength={1} />
            <circle className="hip-pad-ghost__nib" r="7" cx="268" cy="72" />
          </svg>
        )}
      </div>

      <div className="hip-pad-tools">
        <div className="hip-swatches" role="radiogroup" aria-label={bi("잉크 색", "Ink color")}>
          {PIGMENT_SWATCHES.map((swatch, index) => (
            <button
              key={swatch.id}
              ref={(el) => {
                swatchRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              className="hip-swatch"
              data-pigment={swatch.id}
              aria-checked={activePigment === swatch.id}
              aria-label={bi(swatch.ko, swatch.en)}
              title={bi(swatch.ko, swatch.en)}
              tabIndex={activePigment === swatch.id ? 0 : -1}
              onKeyDown={handleSwatchKeyDown}
              onClick={() => setActivePigment(swatch.id)}
            >
              <span className="hip-swatch-dot" aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="hip-pad-actions">
          <button
            type="button"
            className="hip-pad-action hip-pad-action--icon"
            aria-label={bi("예시 선 긋기", "Add a sample line")}
            title={bi("예시 선 긋기", "Add a sample line")}
            onClick={handleAddSampleStroke}
          >
            <PenLine size={20} aria-hidden="true" />
          </button>
          {cleared ? (
            <button ref={restoreRef} type="button" className="hip-pad-action" onClick={restore}>
              <Undo2 size={20} aria-hidden="true" />
              <span>{bi("되돌리기", "Undo")}</span>
            </button>
          ) : (
            <button
              ref={clearRef}
              type="button"
              className="hip-pad-action"
              aria-disabled={strokes.length === 0 && !saveFailed}
              onClick={handleClearPad}
            >
              <Eraser size={20} aria-hidden="true" />
              <span>{bi("지우기", "Clear")}</span>
            </button>
          )}
          <button
            type="button"
            className="hip-pad-action hip-pad-action--save"
            aria-busy={exportState === "saving"}
            aria-disabled={strokes.length === 0 || exportState === "saving"}
            aria-label={bi("투명 PNG 받기", "Download PNG")}
            title={bi("투명 PNG 받기", "Download PNG")}
            onClick={() => { void downloadInk(); }}
          >
            {exportState === "saved" ? <Check size={20} aria-hidden="true" /> : <Download size={20} aria-hidden="true" />}
            <span aria-hidden="true">PNG</span>
          </button>
        </div>
      </div>

      {problem && <p className="hip-pad-meta hip-pad-error">{problem}</p>}
      <p className="sr-only" aria-live="polite">{quiet}</p>
      {exportState === "saved" && <p className="sr-only" role="status">{bi("PNG를 받았어요", "PNG downloaded")}</p>}
      {exportState === "error" && (
        <p className="hip-pad-meta hip-pad-error" role="alert">
          {bi("PNG를 만들지 못했어요. 그린 선은 그대로예요.", "The PNG couldn't be created. Your drawing is still here.")}
        </p>
      )}
    </div>
  );
}
