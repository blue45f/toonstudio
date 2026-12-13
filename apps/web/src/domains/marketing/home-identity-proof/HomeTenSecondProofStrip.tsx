import { ChevronDown, Download, Eraser, Hand, PenLine, Undo2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import {
  clearHomeDemoStrokes,
  createSampleDemoStroke,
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

const PIGMENT_SWATCHES: readonly {
  readonly id: SketchPigmentId;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "vermilion", ko: "주홍", en: "Coral" },
  { id: "cobalt", ko: "코발트", en: "Cobalt" },
  { id: "emerald", ko: "에메랄드", en: "Emerald" },
  { id: "ink", ko: "먹색", en: "Ink" },
] as const;

/**
 * 공개 홈(/) "10초 직접 해 보기" 컬러 잉크 스케치 패드.
 * 마우스·펜은 바로 그린다. 손가락은 "여기서 그려 보기"를 누른 뒤에만 그려,
 * 스크롤하던 엄지가 패드에 갇히지 않는다.
 */
export function HomeTenSecondProofStrip() {
  const bi = useBilingualLocalizer("domains.marketing.HomeTenSecondProofStrip");
  const [persistenceState, setPersistenceState] = useState<PersistenceState>("pending");
  const [strokes, setStrokes] = useState<readonly SketchStroke[]>([]);
  const [activePigment, setActivePigment] = useState<SketchPigmentId>("vermilion");
  const [savedFlag, setSavedFlag] = useState<boolean>(false);
  const [saveFailed, setSaveFailed] = useState<boolean>(false);
  const [touchDrawArmed, setTouchDrawArmed] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paletteId = useId();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteTrigger = useRef<HTMLButtonElement>(null);
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const clearRef = useRef<HTMLButtonElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const activePointsRef = useRef<SketchPoint[]>([]);
  const operation = useRef({ write: 0, download: 0 });

  const pendingInk = useRef<readonly SketchStroke[]>([]);
  const writeTask = useRef<Promise<boolean> | null>(null);
  const [exportState, setExportState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [cleared, setCleared] = useState<readonly SketchStroke[] | null>(null);

  const persistStrokes = useCallback((next: readonly SketchStroke[]) => {
    const seq = ++operation.current.write;
    const write = () => next.length ? saveHomeDemoStrokes(next) : clearHomeDemoStrokes();
    // 지우기와 재실행을 포함한 쓰기 순서를 지킨다. 오래된 응답이 안내를 뒤집지 않게 한다.
    const task = writeTask.current ? writeTask.current.then(write, write) : write();
    writeTask.current = task;
    void task.then((ok) => {
      if (seq !== operation.current.write) return;
      writeTask.current = null;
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
      if (pendingInk.current.length) void saveHomeDemoStrokes(pendingInk.current);
    };
  }, [persistStrokes]);

  useEffect(() => {
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current, activePigment);
  }, [activePigment, strokes]);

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
    const finished = activePointsRef.current;
    activePointsRef.current = [];
    commitNewStroke(finished);
  };

  const handleSwatchKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setPaletteOpen(false);
      paletteTrigger.current?.focus({ preventScroll: true });
      return;
    }
    const currentIndex = PIGMENT_SWATCHES.findIndex((item) => item.id === activePigment);
    const count = PIGMENT_SWATCHES.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = PIGMENT_SWATCHES[nextIndex];
    if (!target) return;
    setActivePigment(target.id);
    swatchRefs.current[nextIndex]?.focus();
  };

  const handlePadPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch" && !touchDrawArmed) return;
    if (pointerIdRef.current !== null || event.isPrimary === false || event.button !== 0) return;
    pointerIdRef.current = event.pointerId;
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
    if (strokes.length) setCleared(strokes);
    applyStrokes([]);
  };

  const restore = () => {
    if (!cleared) return;
    applyStrokes(mergeStrokesById(cleared, strokes));
    clearRef.current?.focus({ preventScroll: true });
  };

  const statusText = saveFailed
    ? bi("이 브라우저에 저장하지 못했어요", "Couldn't save in this browser")
    : persistenceState === "pending"
      ? bi("저장 공간을 확인하고 있어요. 지금 그려도 돼요.", "Checking storage. You can start drawing.")
    : persistenceState === "no"
      ? bi("이 브라우저에는 남지 않아요. 가볍게 그려 보세요.", "This browser won't keep it. Just give it a try.")
      : savedFlag
        ? bi("이 브라우저에 남았어요. 새로고침해도 그대로예요.", "Kept in this browser, even after a reload.")
        : strokes.length > 0
          ? bi("그린 선을 저장하는 중이에요.", "Saving your sketch.")
          : bi("이 연습장은 지금 쓰는 브라우저에 저장돼요.", "This sketch pad saves in your browser.");

  return (
    <div
      className="hip-pad-demo"
      data-proof-card="local-sketch"
      data-persistence={persistenceState}
      data-stroke-count={strokes.length}
      data-active-pigment={activePigment}
      data-touch-draw={touchDrawArmed ? "armed" : "idle"}
    >
      <button
        ref={paletteTrigger}
        type="button"
        className="hip-swatch hip-palette min-h-11"
        aria-expanded={paletteOpen}
        aria-controls={paletteId}
        onClick={() => setPaletteOpen((open) => !open)}
      >
        <span aria-hidden="true" className="hip-palette__inks">
          {PIGMENT_SWATCHES.map(({ id }) => (
            <span key={id} className="hip-swatch-dot" data-pigment={id} data-selected={activePigment === id} />
          ))}
        </span>
        <span>{bi("잉크 색", "Ink color")}</span>
        {PIGMENT_SWATCHES.map(({ id, ko, en }) => activePigment === id && <strong key={id}>{bi(ko, en)}</strong>)}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div
        id={paletteId}
        hidden={!paletteOpen}
        className="hip-swatches"
        role="group"
        aria-label={bi("브러시 잉크 색상", "Brush ink color")}
      >
        {PIGMENT_SWATCHES.map((swatch, index) => (
          <button
            key={swatch.id}
            ref={(el) => {
              swatchRefs.current[index] = el;
            }}
            type="button"
            className="hip-swatch min-h-11"
            data-pigment={swatch.id}
            aria-pressed={activePigment === swatch.id}
            tabIndex={activePigment === swatch.id ? 0 : -1}
            onKeyDown={handleSwatchKeyDown}
            onClick={() => setActivePigment(swatch.id)}
          >
            <span className="hip-swatch-dot" aria-hidden="true" />
            <span>{bi(swatch.ko, swatch.en)}</span>
          </button>
        ))}
      </div>

      <div className="hip-pad-frame">
        <canvas
          ref={canvasRef}
          role="img"
          className="hip-pad-canvas"
          data-touch-draw={touchDrawArmed ? "armed" : undefined}
          width={PAD_WIDTH * 3}
          height={PAD_HEIGHT * 3}
          aria-label={bi("10초 체험용 스케치 패드", "Sketch pad for a quick try")}
          onPointerDown={handlePadPointerDown}
          onPointerMove={handlePadPointerMove}
          onPointerUp={handlePadPointerFinish}
          onPointerCancel={handlePadPointerFinish}
          onLostPointerCapture={handlePadPointerFinish}
        />
        {strokes.length === 0 && (
          <span className="hip-pad-hint" aria-hidden="true">
            {bi("마우스나 펜으로 여기에 그려 보세요", "Draw here with a mouse or pen")}
          </span>
        )}
        {!touchDrawArmed && (
          <button type="button" className="hip-pad-arm min-h-11" onClick={() => setTouchDrawArmed(true)}>
            <Hand size={18} aria-hidden="true" />
            <span className="hip-pad-arm__label">{bi("여기서 그려 보기", "Draw here")}</span>
          </button>
        )}
      </div>

      <p className="hip-pad-meta" aria-live="polite">
        <span className={saveFailed ? "hip-pad-error" : undefined}>{statusText}</span>
      </p>

      <div className="hip-pad-actions">
        {touchDrawArmed && (
          <button type="button" className="hip-pad-action hip-pad-action--touch min-h-11" onClick={() => setTouchDrawArmed(false)}>
            <Hand size={16} aria-hidden="true" />
            {bi("그리기 끝내기", "Done drawing")}
          </button>
        )}
        {cleared && (
          <button type="button" className="hip-pad-action min-h-11" onClick={restore}>
            <Undo2 size={16} aria-hidden="true" />
            {bi("지우기 취소", "Undo clear")}
          </button>
        )}
        <button type="button" className="hip-pad-action hip-pad-action--sample min-h-11" onClick={handleAddSampleStroke}>
          <PenLine size={16} aria-hidden="true" />
          {bi("예시 선 긋기", "Add a sample line")}
        </button>
        {(strokes.length > 0 || cleared || saveFailed) && (
          <button ref={clearRef} type="button" className="hip-pad-action min-h-11" aria-disabled={strokes.length === 0 && !saveFailed} onClick={handleClearPad}>
            <Eraser size={16} aria-hidden="true" />
            {bi("지우기", "Clear")}
          </button>
        )}
        {strokes.length > 0 && (
          <button
            type="button"
            className="hip-pad-action hip-pad-action--save min-h-11"
            aria-busy={exportState === "saving"}
            aria-disabled={exportState === "saving"}
            onClick={() => { void downloadInk(); }}
          >
            <Download size={16} aria-hidden="true" />
            {bi("투명 PNG 받기", "Download PNG")}
          </button>
        )}
      </div>
      {exportState === "saved" && (
        <p className="hip-pad-meta" role="status">
          {bi("종이 없이 선만 담았어요. 원고에 PNG를 불러와 겹쳐 보세요.", "Just your lines, no paper. Import the PNG as an overlay on your page.")}
        </p>
      )}
      {exportState === "error" && (
        <p className="hip-pad-meta hip-pad-error" role="alert">
          {bi("파일을 만들지 못했어요. 그린 선은 그대로예요.", "The PNG couldn't be created. Your drawing is still here.")}
        </p>
      )}
    </div>
  );
}
