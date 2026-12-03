/**
 * StudioQuickShapeGuide — 퀵쉐이프 안내 패널.
 *
 * 10초 규칙: "그리고 잠깐 누르고 있으면 삐뚤빼뚤한 선이 반듯한 도형으로" 한 줄로 목적 전달.
 * - 실제 `quick-shape.ts` 분류기로 만든 SVG 애니메이션 가이드:
 *   삐뚤빼뚤한 타원 그리기 → 0.5초 홀드 링 → 반듯한 타원으로 보정 (6초 루프).
 * - "완벽 도형" 토글: 두 번째 손가락을 댄 것처럼 타원→원으로 바꾼다.
 * - ko/en (defineBilingualText), 라이트/다크 (테마 CSS 변수), 390px,
 *   reduced-motion 대응 (모션 끄면 최종 보정 상태만 표시).
 */
import { useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useT } from "@/shared/lib/i18n";
import {
  defineBilingualText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  classifyQuickShape,
  perfectifyQuickShape,
  quickShapeGeometryToSvgPathData,
  type QuickShapePoint,
} from "./quick-shape";

/* ------------------------------------------------------------------ */
/* 카피 (ko/en authored)                                                */
/* ------------------------------------------------------------------ */

const COPY = {
  panelLabel: defineBilingualText(
    "StudioQuickShapeGuide",
    "panelLabel",
    "퀵쉐이프 안내",
    "QuickShape guide",
  ),
  eyebrow: defineBilingualText(
    "StudioQuickShapeGuide",
    "eyebrow",
    "퀵쉐이프",
    "QuickShape",
  ),
  headline: defineBilingualText(
    "StudioQuickShapeGuide",
    "headline",
    "그리고 잠깐 누르고 있으면 삐뚤빼뚤한 선이 반듯한 도형으로",
    "Draw, hold a moment, and a wobbly line becomes a clean shape",
  ),
  sub: defineBilingualText(
    "StudioQuickShapeGuide",
    "sub",
    "펜을 떼지 않고 0.5초만 누르고 계세요. 직선, 타원, 사각형, 삼각형으로 자동 보정돼요.",
    "Keep the pen down for half a second. Auto-corrects to line, ellipse, rectangle, or triangle.",
  ),
  demoAria: defineBilingualText(
    "StudioQuickShapeGuide",
    "demoAria",
    "퀵쉐이프 동작 데모: 삐뚤빼뚤한 타원이 홀드 후 반듯한 타원으로 보정돼요",
    "QuickShape demo: a wobbly ellipse is corrected to a clean ellipse after holding",
  ),
  shapeGroupAria: defineBilingualText(
    "StudioQuickShapeGuide",
    "shapeGroupAria",
    "데모 도형 선택",
    "Select demo shape",
  ),
  shapeEllipse: defineBilingualText("StudioQuickShapeGuide", "shapeEllipse", "타원", "Ellipse"),
  shapeRectangle: defineBilingualText(
    "StudioQuickShapeGuide",
    "shapeRectangle",
    "사각형",
    "Rectangle",
  ),
  shapeTriangle: defineBilingualText(
    "StudioQuickShapeGuide",
    "shapeTriangle",
    "삼각형",
    "Triangle",
  ),
  shapeLine: defineBilingualText("StudioQuickShapeGuide", "shapeLine", "직선", "Line"),
  perfectToggle: defineBilingualText(
    "StudioQuickShapeGuide",
    "perfectToggle",
    "완벽 도형",
    "Perfect shape",
  ),
  perfectOn: defineBilingualText(
    "StudioQuickShapeGuide",
    "perfectOn",
    "두 번째 손가락을 대고 있으면 완벽한 원이 돼요",
    "Second finger down — becomes a perfect circle",
  ),
  perfectOff: defineBilingualText(
    "StudioQuickShapeGuide",
    "perfectOff",
    "두 번째 손가락을 대면 완벽한 원, 정사각형, 정삼각형이 돼요",
    "Touch a second finger for a perfect circle, square, or equilateral triangle",
  ),
  replay: defineBilingualText("StudioQuickShapeGuide", "replay", "다시 보기", "Replay"),
  confidence: defineBilingualText(
    "StudioQuickShapeGuide",
    "confidence",
    "인식 신뢰도",
    "Recognition confidence",
  ),
  holdCaption: defineBilingualText(
    "StudioQuickShapeGuide",
    "holdCaption",
    "홀딩 중…",
    "Holding…",
  ),
  step1: defineBilingualText(
    "StudioQuickShapeGuide",
    "step1",
    "대충 그려요",
    "Sketch roughly",
  ),
  step2: defineBilingualText(
    "StudioQuickShapeGuide",
    "step2",
    "펜을 떼지 말고 0.5초 유지",
    "Hold 0.5s without lifting",
  ),
  step3: defineBilingualText(
    "StudioQuickShapeGuide",
    "step3",
    "반듯한 도형으로 보정",
    "Snaps to a clean shape",
  ),
  note: defineBilingualText(
    "StudioQuickShapeGuide",
    "note",
    "애매하면 원본을 그대로 둬요. 직선은 15° 단위로 스냅돼요.",
    "Keeps your original when unsure. Lines snap to 15° steps.",
  ),
} as const;

/* ------------------------------------------------------------------ */
/* 데모 스트로크 (결정적 시드)                                           */
/* ------------------------------------------------------------------ */

type DemoShapePresetId = "ellipse" | "rectangle" | "triangle" | "line";

function wobblyEllipsePoints(): QuickShapePoint[] {
  let seed = 987654321;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const points: QuickShapePoint[] = [];
  const n = 44;
  for (let i = 0; i <= n; i += 1) {
    const angle = (i / n) * Math.PI * 2;
    const wobble = 1 + rand() * 0.14;
    points.push({
      x: 160 + Math.cos(angle) * 95 * wobble,
      y: 85 + Math.sin(angle) * 52 * wobble,
    });
  }
  return points;
}

function wobblyPolygonPoints(vertices: ReadonlyArray<QuickShapePoint>): QuickShapePoint[] {
  let seed = 135792468;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const points: QuickShapePoint[] = [];
  const stepsPerEdge = 12;
  for (let e = 0; e < vertices.length; e += 1) {
    const a = vertices[e]!;
    const b = vertices[(e + 1) % vertices.length]!;
    for (let s = 0; s < stepsPerEdge; s += 1) {
      const t = s / stepsPerEdge;
      points.push({
        x: a.x + (b.x - a.x) * t + rand() * 2.2,
        y: a.y + (b.y - a.y) * t + rand() * 2.2,
      });
    }
  }
  points.push({ ...vertices[0]! });
  return points;
}

function wobblyLinePoints(): QuickShapePoint[] {
  let seed = 246813579;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const points: QuickShapePoint[] = [];
  const n = 24;
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    points.push({
      x: 42 + t * 236,
      y: 120 - t * 70 + rand() * 2.4,
    });
  }
  return points;
}

function buildDemoShapePoints(shape: DemoShapePresetId): QuickShapePoint[] {
  switch (shape) {
    case "rectangle":
      return wobblyPolygonPoints([
        { x: 68, y: 36 },
        { x: 252, y: 36 },
        { x: 252, y: 134 },
        { x: 68, y: 134 },
      ]);
    case "triangle":
      return wobblyPolygonPoints([
        { x: 160, y: 28 },
        { x: 248, y: 138 },
        { x: 72, y: 138 },
      ]);
    case "line":
      return wobblyLinePoints();
    case "ellipse":
    default:
      return wobblyEllipsePoints();
  }
}

function polylinePathData(points: ReadonlyArray<QuickShapePoint>): string {
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join("");
}

/* ------------------------------------------------------------------ */
/* 패널                                                                 */
/* ------------------------------------------------------------------ */

export function StudioQuickShapeGuide(): ReactElement {
  useBilingualI18nRevision();
  const t = useT();
  const [demoShape, setDemoShape] = useState<DemoShapePresetId>("ellipse");
  const [perfect, setPerfect] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const shapeRadioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const shapeOptions: ReadonlyArray<{ id: DemoShapePresetId; labelKey: string }> = [
    { id: "ellipse", labelKey: COPY.shapeEllipse },
    { id: "rectangle", labelKey: COPY.shapeRectangle },
    { id: "triangle", labelKey: COPY.shapeTriangle },
    { id: "line", labelKey: COPY.shapeLine },
  ];

  const handleShapeKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLButtonElement>,
  ): void => {
    const count = shapeOptions.length;
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex >= 0) {
      event.preventDefault();
      setDemoShape(shapeOptions[nextIndex]!.id);
      setReplayKey((k) => k + 1);
      shapeRadioRefs.current[nextIndex]?.focus();
    }
  };

  const wobblyPoints = useMemo(() => buildDemoShapePoints(demoShape), [demoShape]);
  const wobblyD = useMemo(() => polylinePathData(wobblyPoints), [wobblyPoints]);
  const classified = useMemo(() => classifyQuickShape(wobblyPoints), [wobblyPoints]);
  const displayed = useMemo(
    () => (perfect ? perfectifyQuickShape(classified) : classified),
    [classified, perfect],
  );
  const cleanD = useMemo(
    () => quickShapeGeometryToSvgPathData(displayed.geometry),
    [displayed],
  );
  const endPoint = wobblyPoints[wobblyPoints.length - 1]!;

  return (
    <section
      aria-label={t(COPY.panelLabel)}
      className="w-full max-w-[420px] rounded-3xl border p-5 sm:p-6"
      style={{
        background: "var(--color-panel)",
        borderColor: "var(--color-line)",
        color: "var(--color-fg)",
      }}
    >
      <style>{`
        @keyframes qsg-draw {
          0% { stroke-dashoffset: 1000; }
          28% { stroke-dashoffset: 0; }
          100% { stroke-dashoffset: 0; }
        }
        @keyframes qsg-wobbly-visibility {
          0%, 46% { opacity: 1; }
          58%, 100% { opacity: 0; }
        }
        @keyframes qsg-holdring {
          0%, 30% { opacity: 0; transform: scale(0.5); }
          38% { opacity: 0.95; transform: scale(1); }
          48% { opacity: 0.95; transform: scale(1.4); }
          56%, 100% { opacity: 0; transform: scale(1.6); }
        }
        @keyframes qsg-clean-visibility {
          0%, 50% { opacity: 0; }
          62%, 90% { opacity: 1; }
          100% { opacity: 0; }
        }
        .qsg-anim { animation-duration: 6s; animation-iteration-count: infinite; }
        .qsg-draw { animation-name: qsg-draw; }
        .qsg-wobbly { animation-name: qsg-wobbly-visibility; }
        .qsg-holdring {
          animation-name: qsg-holdring;
          transform-box: fill-box;
          transform-origin: center;
        }
        .qsg-clean { animation-name: qsg-clean-visibility; }
        @media (prefers-reduced-motion: reduce) {
          .qsg-anim { animation: none !important; }
          .qsg-wobbly { opacity: 0 !important; }
          .qsg-holdring { display: none !important; }
          .qsg-clean { opacity: 1 !important; }
        }
      `}</style>

      <p
        className="text-xs font-semibold uppercase tracking-[0.18em]"
        style={{ color: "var(--color-accent)" }}
      >
        {t(COPY.eyebrow)}
      </p>
      <h2 className="mt-1 text-xl font-semibold leading-snug sm:text-2xl">
        {t(COPY.headline)}
      </h2>
      <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--color-fg-2)" }}>
        {t(COPY.sub)}
      </p>

      {/* 데모 도형 선택 (Roving Tabindex) */}
      <div
        className="mt-3 grid grid-cols-4 gap-1.5"
        role="radiogroup"
        aria-label={t(COPY.shapeGroupAria)}
      >
        {shapeOptions.map((option, index) => {
          const active = option.id === demoShape;
          return (
            <button
              key={option.id}
              ref={(el) => {
                shapeRadioRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => {
                setDemoShape(option.id);
                setReplayKey((k) => k + 1);
              }}
              onKeyDown={(e) => handleShapeKeyDown(index, e)}
              className="rounded-xl px-2.5 py-1.5 text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2"
              style={
                active
                  ? {
                      background: "var(--color-accent)",
                      color: "var(--color-on-accent)",
                    }
                  : {
                      background: "var(--color-raised)",
                      color: "var(--color-fg-2)",
                      border: "1px solid var(--color-line)",
                    }
              }
            >
              {t(option.labelKey)}
            </button>
          );
        })}
      </div>

      {/* 애니메이션 데모 */}
      <div
        className="mt-3 overflow-hidden rounded-2xl border"
        style={{ borderColor: "var(--color-line)", background: "var(--color-canvas)" }}
      >
        <svg
          key={replayKey}
          viewBox="0 0 320 170"
          className="block h-44 w-full"
          role="img"
          aria-label={t(COPY.demoAria)}
        >
          {/* 삐뚤빼뚤한 원본 스트로크 */}
          <path
            d={wobblyD}
            fill="none"
            stroke="var(--color-fg-3)"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1000}
            strokeDasharray={1000}
            className="qsg-anim qsg-draw qsg-wobbly"
          />
          {/* 홀드 링 */}
          <circle
            cx={endPoint.x}
            cy={endPoint.y}
            r={16}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={3}
            className="qsg-anim qsg-holdring"
          />
          {/* 보정된 도형 */}
          <path
            d={cleanD}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={5}
            strokeLinecap="round"
            className="qsg-anim qsg-clean"
          />
        </svg>
        <div
          className="flex items-center justify-between border-t px-4 py-2.5"
          style={{ borderColor: "var(--color-line)" }}
        >
          <p className="text-xs" style={{ color: "var(--color-fg-3)" }}>
            <span aria-hidden="true">◉ </span>
            {t(COPY.holdCaption)}{" "}
            <span className="tabular-nums">
              {t(COPY.confidence)} {Math.round(displayed.confidence * 100)}%
            </span>
          </p>
          <button
            type="button"
            onClick={() => setReplayKey((k) => k + 1)}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              background: "var(--color-raised)",
              color: "var(--color-fg-2)",
              border: "1px solid var(--color-line)",
            }}
          >
            {t(COPY.replay)}
          </button>
        </div>
      </div>

      {/* 완벽 도형 토글 */}
      <button
        type="button"
        onClick={() => setPerfect((v) => !v)}
        aria-pressed={perfect}
        className="mt-3 flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{
          background: perfect ? "var(--color-accent-soft)" : "var(--color-raised)",
          borderColor: "var(--color-line)",
        }}
      >
        <span>
          <span className="block text-sm font-bold">{t(COPY.perfectToggle)}</span>
          <span className="mt-0.5 block text-xs" style={{ color: "var(--color-fg-2)" }}>
            {t(perfect ? COPY.perfectOn : COPY.perfectOff)}
          </span>
        </span>
        <span
          aria-hidden="true"
          className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
          style={{ background: perfect ? "var(--color-accent)" : "var(--color-line)" }}
        >
          <span
            className="absolute top-0.5 h-5 w-5 rounded-full shadow transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none"
            style={{
              left: perfect ? "1.375rem" : "0.125rem",
              background: "var(--color-on-accent)",
            }}
          />
        </span>
      </button>

      {/* 3단계 안내 */}
      <ol className="mt-4 space-y-1.5 border-t pt-4" style={{ borderColor: "var(--color-line)" }}>
        {[
          { n: "1", labelKey: COPY.step1 },
          { n: "2", labelKey: COPY.step2 },
          { n: "3", labelKey: COPY.step3 },
        ].map((step) => (
          <li key={step.n} className="flex items-center gap-2.5 text-[13px]">
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              style={{ background: "var(--color-accent-soft)", color: "var(--color-accent)" }}
            >
              {step.n}
            </span>
            <span style={{ color: "var(--color-fg-2)" }}>{t(step.labelKey)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs leading-relaxed" style={{ color: "var(--color-fg-3)" }}>
        {t(COPY.note)}
      </p>
    </section>
  );
}

export default StudioQuickShapeGuide;

