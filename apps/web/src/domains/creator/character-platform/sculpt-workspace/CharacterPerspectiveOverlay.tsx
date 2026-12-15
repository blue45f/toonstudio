/**
 * 투시 맞춤 오버레이 — 백플레이트 위에 수평선과 소실선 두 쌍을 긋는 끌기 · 키보드 핸들.
 *
 * 선 좌표는 배경 사각형 기준 정규화 값(0~1)으로 저장해 창 크기 · 기기 방향이 바뀌어도 그림 위 같은 자리에 남는다
 * (`backplate-perspective-lines.ts`). 핸들은 버튼이라 Tab 으로 닿고 방향키(Shift 는 10 px)로 옮긴다. 발 위치 지정 중에는 표면 전체가 버튼 하나가
 * 되어 한 번의 클릭을 받는다. 키보드로는 방향키로 십자 표시를 옮기고 Enter 로 정한다.
 * 이 오버레이도 DOM 전용이라 캡처에 들어가지 않는다.
 */
import { useEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { perspectiveLinesInPixels, perspectivePointFromSurface, perspectivePointInPixels } from "./backplate-perspective-lines";

import type { BackplatePoint, BackplateSurfaceSize } from "./backplate-perspective";
import type { BackplateSurfaceRect } from "./backplate-surface";
import type {
  PerspectiveAnchor, PerspectiveLineKey, PerspectiveLines, PerspectiveMode, PerspectiveSolvedMarks,
} from "./backplate-perspective-lines";
import type { KeyboardEvent, PointerEvent } from "react";

import { cn } from "@/shared/lib/utils";

const LINE_LABEL: Readonly<Record<PerspectiveLineKey, string>> = {
  a0: "첫째 방향 1번 선", a1: "첫째 방향 2번 선", b0: "둘째 방향 1번 선", b1: "둘째 방향 2번 선", horizon: "수평선",
};

const LINE_COLOR: Readonly<Record<PerspectiveLineKey, string>> = {
  a0: "oklch(0.72 0.15 230)", a1: "oklch(0.72 0.15 230)",
  b0: "oklch(0.78 0.16 70)", b1: "oklch(0.78 0.16 70)",
  horizon: "oklch(0.72 0.2 330)",
};

export interface CharacterPerspectiveOverlayProps {
  readonly lines: PerspectiveLines;
  readonly mode: PerspectiveMode;
  readonly editing: boolean;
  readonly footPick: boolean;
  readonly solved: PerspectiveSolvedMarks | null;
  /** 배경 사각형 기준 점을 받는다. */
  readonly onMove: (key: PerspectiveLineKey, end: "a" | "b", point: BackplatePoint) => void;
  readonly onFoot: (point: BackplatePoint, size: BackplateSurfaceSize) => void;
  /** 부모가 잰 WebGL 캔버스 표면(무대 기준). */
  readonly surface: BackplateSurfaceRect;
  /** 선 좌표가 기대는 배경 사각형(표면 정규화 좌표). */
  readonly anchor: PerspectiveAnchor;
}

export function CharacterPerspectiveOverlay(props: CharacterPerspectiveOverlayProps) {
  const { lines, mode, editing, footPick, solved, onMove, onFoot, surface, anchor } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<BackplatePoint>({ x: 0.5, y: 0.75 });
  const footRef = useRef<HTMLButtonElement>(null);
  // 발 위치 지정을 켜면 표면 버튼으로 포커스를 옮겨 키보드로도 바로 고를 수 있게 한다.
  useEffect(() => { if (footPick) footRef.current?.focus({ preventScroll: true }); }, [footPick]);
  const keys: readonly PerspectiveLineKey[] = mode === "two-point" ? ["a0", "a1", "b0", "b1"] : ["horizon"];
  const visible = editing || footPick || solved !== null;
  const toNormalized = (clientX: number, clientY: number): BackplatePoint | null => {
    const bounds = rootRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      x: Math.min(1.5, Math.max(-0.5, (clientX - bounds.left) / bounds.width)),
      y: Math.min(1.5, Math.max(-0.5, (clientY - bounds.top) / bounds.height)),
    };
  };
  const dragHandlers = (key: PerspectiveLineKey, end: "a" | "b") => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
      const point = toNormalized(event.clientX, event.clientY);
      if (point) onMove(key, end, perspectivePointFromSurface(point, anchor));
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      const step = event.shiftKey ? 10 : 1;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      const current = lines[key][end];
      // 한 번에 화면 1 px(Shift 10 px)만큼: 배경 사각형의 픽셀 크기로 나눈다.
      onMove(key, end, {
        x: current.x + delta[0]! / (surface.width * anchor.width),
        y: current.y + delta[1]! / (surface.height * anchor.height),
      });
    },
  });
  const pixel = perspectiveLinesInPixels(lines, surface, anchor);
  const solvedPixel = solved ? {
    horizon: { a: perspectivePointInPixels(solved.horizon.a, anchor, surface), b: perspectivePointInPixels(solved.horizon.b, anchor, surface) },
    vanishingPoints: solved.vanishingPoints.map((point) => perspectivePointInPixels(point, anchor, surface)),
  } : null;
  return (
    <div
      ref={rootRef}
      data-character-perspective-overlay={editing ? "editing" : footPick ? "foot" : "idle"}
      className="pointer-events-none absolute z-[15] overflow-hidden"
      style={{ left: surface.x, top: surface.y, width: surface.width, height: surface.height }}
    >
      {footPick ? (
        <button
          ref={footRef}
          type="button"
          data-character-foot-pick="true"
          aria-label={`발 위치 고르기: 원고에서 캐릭터가 설 자리를 누르세요. 키보드는 방향키로 십자 표시(가로 ${Math.round(cursor.x * 100)}%, 세로 ${Math.round(cursor.y * 100)}%)를 옮기고 Enter 로 정해요.`}
          className={cn("pointer-events-auto absolute inset-0 cursor-crosshair bg-transparent", STUDIO_FOCUS_RING)}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 10 : 1;
            const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
            if (!delta) return;
            event.preventDefault();
            event.stopPropagation();
            setCursor((current) => ({
              x: Math.min(1, Math.max(0, current.x + delta[0]! / surface.width)),
              y: Math.min(1, Math.max(0, current.y + delta[1]! / surface.height)),
            }));
          }}
          onClick={(event) => {
            // 키보드로 누른 클릭(detail 0)은 십자 표시 자리를 쓴다.
            const point = event.detail === 0 ? cursor : toNormalized(event.clientX, event.clientY);
            if (point) onFoot({ x: point.x * surface.width, y: point.y * surface.height }, surface);
          }}
        >
          <span aria-hidden className="absolute size-5 -translate-x-1/2 -translate-y-1/2 border-2 border-on-scrim mix-blend-difference [border-radius:50%]"
            style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }} />
        </button>
      ) : null}
      {visible ? (
        <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${surface.width} ${surface.height}`}>
          {solvedPixel ? <line x1={solvedPixel.horizon.a.x} y1={solvedPixel.horizon.a.y} x2={solvedPixel.horizon.b.x} y2={solvedPixel.horizon.b.y}
            stroke={LINE_COLOR.horizon} strokeWidth={1.5} strokeDasharray="8 6" /> : null}
          {editing ? keys.map((key) => (
            <line key={key} x1={pixel[key].a.x} y1={pixel[key].a.y} x2={pixel[key].b.x} y2={pixel[key].b.y}
              stroke={LINE_COLOR[key]} strokeWidth={2} />
          )) : null}
          {solvedPixel?.vanishingPoints.map((point, index) => (
            <circle key={index} cx={point.x} cy={point.y} r={6} fill="none" stroke={index === 0 ? LINE_COLOR.a0 : LINE_COLOR.b0} strokeWidth={2} />
          ))}
        </svg>
      ) : null}
      {editing ? keys.flatMap((key) => (["a", "b"] as const).map((end) => {
        const point = pixel[key][end];
        return (
          <button
            key={`${key}-${end}`}
            type="button"
            data-character-perspective-handle={`${key}-${end}`}
            aria-label={`${LINE_LABEL[key]} ${end === "a" ? "시작점" : "끝점"} (가로 ${Math.round(lines[key][end].x * 100)}%, 세로 ${Math.round(lines[key][end].y * 100)}%). 방향키로 옮겨요.`}
            className={cn("pointer-events-auto absolute grid size-11 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full", STUDIO_FOCUS_RING)}
            style={{ left: point.x, top: point.y }}
            {...dragHandlers(key, end)}
          >
            <span aria-hidden className="size-3.5 rounded-full border-2 border-on-scrim shadow" style={{ background: LINE_COLOR[key] }} />
          </button>
        );
      })) : null}
    </div>
  );
}
