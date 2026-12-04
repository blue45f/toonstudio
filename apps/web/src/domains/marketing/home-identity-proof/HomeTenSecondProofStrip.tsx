import { Eraser, Hand, PenLine } from "lucide-react";
import {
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
  loadHomeDemoStrokes,
  MAX_DEMO_STROKES,
  MAX_POINTS_PER_STROKE,
  probeHomeDemoPersistence,
  saveHomeDemoStrokes,
  type SketchPigmentId,
  type SketchPoint,
  type SketchStroke,
} from "./home-demo-persistence";
import {
  capturePointerSafely,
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
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pointerIdRef = useRef<number | null>(null);
  const activePointsRef = useRef<SketchPoint[]>([]);
  const saveSeqRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    void probeHomeDemoPersistence().then(async (probe) => {
      if (!active) return;
      if (!probe.supported) {
        setPersistenceState("no");
        return;
      }
      const restored = await loadHomeDemoStrokes();
      if (!active) return;
      setStrokes((current) => (current.length > 0 ? current : restored));
      setSavedFlag(restored.length > 0);
      setSaveFailed(false);
      setPersistenceState("yes");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    renderStrokesToCanvas(canvasRef.current, strokes, [], activePigment);
  }, [activePigment, strokes]);

  const persistStrokes = (nextStrokes: readonly SketchStroke[]) => {
    if (persistenceState !== "yes") return;
    const seq = ++saveSeqRef.current;
    const operation = nextStrokes.length > 0 ? saveHomeDemoStrokes(nextStrokes) : clearHomeDemoStrokes();
    void operation.then((ok) => {
      if (seq !== saveSeqRef.current) return;
      setSavedFlag(ok && nextStrokes.length > 0);
      setSaveFailed(!ok);
    });
  };

  const applyStrokes = (nextStrokes: readonly SketchStroke[]) => {
    setStrokes(nextStrokes);
    setSaveFailed(false);
    persistStrokes(nextStrokes);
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
    applyStrokes([]);
  };

  const statusText = saveFailed
    ? bi("이 브라우저에 저장하지 못했어요", "Couldn't save in this browser")
    : persistenceState === "no"
      ? bi("이 브라우저에는 남지 않아요. 가볍게 그려 보세요.", "This browser won't keep it. Just give it a try.")
      : savedFlag
        ? bi("이 브라우저에 남았어요. 새로고침해도 그대로예요.", "Kept in this browser, even after a reload.")
        : bi("그린 선은 이 브라우저에 바로 남아요.", "Your lines stay in this browser as you draw.");

  return (
    <div
      className="hip-pad-demo"
      data-proof-card="local-sketch"
      data-persistence={persistenceState}
      data-stroke-count={strokes.length}
      data-active-pigment={activePigment}
      data-touch-draw={touchDrawArmed ? "armed" : "idle"}
    >
      <div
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
          width={PAD_WIDTH}
          height={PAD_HEIGHT}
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
        <button type="button" className="hip-pad-action hip-pad-action--sample min-h-11" onClick={handleAddSampleStroke}>
          <PenLine size={16} aria-hidden="true" />
          {bi("예시 선 긋기", "Add a sample line")}
        </button>
        <button type="button" className="hip-pad-action min-h-11" aria-disabled={strokes.length === 0 && !saveFailed} onClick={handleClearPad}>
          <Eraser size={16} aria-hidden="true" />
          {bi("지우기", "Clear")}
        </button>
      </div>
    </div>
  );
}
