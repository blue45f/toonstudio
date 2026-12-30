import { useId, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { AutoLayoutSolvedRect } from "../canvas/studio-auto-layout-grid-engine";
import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";

interface SamplePictureProps {
  readonly loaderId: StudioEcosystemLoaderId;
  readonly preview: string;
}

type Rect = Pick<AutoLayoutSolvedRect, "x" | "y" | "width" | "height">;
type Point = Pick<Rect, "x" | "y">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readResult(preview: string): Record<string, unknown> | null {
  // safeJsonPreview가 자른 결과는 일부만 추측해서 그리지 않는다.
  if (!preview || preview.length > 1400) return null;
  try {
    const value: unknown = JSON.parse(preview);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function isPixel(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100_000;
}

function isPoint(value: unknown): value is Point & Record<string, unknown> {
  return isRecord(value) && isPixel(value.x) && isPixel(value.y);
}

function isRect(value: unknown): value is Rect {
  return isRecord(value) && isPoint(value)
    && isPixel(value.width) && value.width >= 0.01 && isPixel(value.x + value.width)
    && isPixel(value.height) && value.height >= 0.01 && isPixel(value.y + value.height);
}

function isListOf<T>(value: unknown, valid: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 64 && value.every(valid);
}

/** 예시의 실제 도형만 표시한다. SVG 속성에는 검증한 숫자와 색만 전달한다. */
export function StudioExpandedSamplePicture({ loaderId, preview }: SamplePictureProps): ReactElement | null {
  const bt = useBilingual("StudioExpandedSamplePicture");
  const caption = useId();
  if (loaderId !== "auto-layout-grid-engine" && loaderId !== "colorize-mask-engine") return null;
  const result = readResult(preview);
  if (!result) return null;

  let title: string;
  let detail: string;
  let viewBox: string;
  let drawing: ReactElement;
  let background = "bg-panel";
  if (loaderId === "auto-layout-grid-engine") {
    const { containerRect: box, children } = result;
    if (!isRect(box) || !isListOf(children, isRect)) return null;
    if (children.some(child => child.x < box.x || child.y < box.y
      || child.x + child.width > box.x + box.width || child.y + child.height > box.y + box.height)) return null;

    title = bt("배치 예시", "Layout sample");
    detail = `${box.width} × ${box.height} px · ${bt("항목", "Items")} ${children.length}`;
    const [first, second] = children;
    if (children.length === 2 && first && second && first.y === second.y && second.x >= first.x + first.width) {
      const gap = Number((second.x - first.x - first.width).toFixed(2));
      detail += ` · ${bt("간격", "Gap")} ${gap} px`;
    }
    viewBox = `${box.x} ${box.y} ${box.width} ${box.height}`;
    drawing = (
      <g stroke="currentColor">
        <rect x={box.x} y={box.y} width={box.width} height={box.height} className="text-fg-3"
          fill="none" vectorEffect="non-scaling-stroke" />
        {children.map(({ x, y, width, height }, index) => (
          <rect key={index} x={x} y={y} width={width} height={height} className={index % 2 === 0 ? "text-accent" : "text-pigment-draw"}
            fill="currentColor" fillOpacity={0.2} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    );
  } else {
    const { colorHex, points, radiusPx, transparent } = result;
    if (transparent !== undefined && transparent !== false) return null;
    if (typeof colorHex !== "string" || !/^#[0-9a-f]{6}$/iu.test(colorHex)
      || !isPixel(radiusPx) || !Number.isInteger(radiusPx) || radiusPx < 1 || radiusPx > 48
      || !isListOf(points, isPoint)) return null;
    const start = points[0];
    if (!start) return null;
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const width = radiusPx * 2;
    const x = Math.min(...xs) - width;
    const y = Math.min(...ys) - width;
    viewBox = `${x} ${y} ${Math.max(...xs) - x + width} ${Math.max(...ys) - y + width}`;
    title = bt("채색 힌트 예시", "Color hint sample");
    detail = `${colorHex} · ${bt("굵기", "Width")} ${width} px`;
    // 밝은 획과 어두운 획 모두 원래 색으로 보이도록 바탕만 바꾼다.
    const rgb = Number.parseInt(colorHex.slice(1), 16);
    const brightness = (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114;
    background = brightness > 128_000 ? "bg-scrim" : "bg-on-scrim";
    drawing = points.length === 1
      ? <circle cx={start.x} cy={start.y} r={radiusPx} fill={colorHex} />
      : <polyline points={points.map(point => `${point.x},${point.y}`).join(" ")}
          stroke={colorHex} strokeWidth={width} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
  }

  return (
    <figure className="m-0 min-w-0 space-y-1.5">
      <figcaption id={caption} className="flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs [word-break:keep-all]">
        <span className="font-semibold text-fg">{title}</span>
        <span className="text-fg-2 tabular-nums [overflow-wrap:anywhere]">{detail}</span>
      </figcaption>
      <div className={`rounded-lg border border-line p-2.5 ${background}`}>
        <svg role="img" aria-labelledby={caption} width="100%" viewBox={viewBox}
          preserveAspectRatio="xMidYMid meet" className="block h-auto max-h-36 max-w-full overflow-visible">
          {drawing}
        </svg>
      </div>
    </figure>
  );
}
