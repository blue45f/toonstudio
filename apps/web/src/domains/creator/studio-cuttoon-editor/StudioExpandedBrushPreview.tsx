import { MAX_COORDINATE, MAX_STROKE_WIDTH } from "../live/studio-crdt-document-constants";

import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import type { ReactNode } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface PreviewProps {
  readonly loaderId: StudioEcosystemLoaderId;
  readonly preview: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPreview(preview: string) {
  if (typeof preview !== "string" || !preview || preview.length > 1400) return null;
  try {
    const data: unknown = JSON.parse(preview);
    return isRecord(data) ? data : null;
  } catch {
    // 실행 결과가 길어 중간에 잘린 경우에도 원문은 상위 패널의 상세 결과에 남는다.
    return null;
  }
}

function PreviewFigure({ title, summary, viewBox, children }: {
  readonly title: string;
  readonly summary: string;
  readonly viewBox: string;
  readonly children: ReactNode;
}) {
  return (
    <figure className="min-w-0 space-y-2 text-xs leading-relaxed [overflow-wrap:anywhere] [word-break:keep-all]">
      <figcaption aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <strong className="text-fg">{title}</strong>
        <span className="tabular-nums text-fg-2">{summary}</span>
      </figcaption>
      <svg
        role="img"
        aria-label={`${title} · ${summary}`}
        viewBox={viewBox}
        className="block h-36 w-full min-w-0 rounded-lg border border-line bg-canvas p-2 text-fg"
      >
        {children}
      </svg>
    </figure>
  );
}

interface WidthSample {
  readonly t: number;
  readonly leftWidthPx: number;
  readonly rightWidthPx: number;
}

function isWidthSample(value: unknown): value is WidthSample {
  if (!isRecord(value)) return false;
  const { t, leftWidthPx, rightWidthPx } = value;
  return typeof t === "number" && t >= 0 && t <= 1
    && typeof leftWidthPx === "number" && leftWidthPx >= 0
    && typeof rightWidthPx === "number" && rightWidthPx >= 0
    && leftWidthPx + rightWidthPx <= MAX_STROKE_WIDTH;
}

function widthProfile(samples: unknown) {
  if (!Array.isArray(samples) || samples.length < 2 || !samples.every(isWidthSample)) return null;
  let lastT = -1;
  for (const { t } of samples) {
    if (t <= lastT) return null;
    lastT = t;
  }
  const left = Math.max(...samples.map((sample) => sample.leftWidthPx));
  const right = Math.max(...samples.map((sample) => sample.rightWidthPx));
  const peak = Math.max(left, right);
  if (!peak) return null;
  // 좌우에 같은 배율을 쓰고 측정한 위치만 차례로 잇는다.
  const leftEdge = samples.map((sample) => `${64 - sample.leftWidthPx / peak * 56},${8 + sample.t * 112}`);
  const rightEdge = samples.map((sample) => `${64 + sample.rightWidthPx / peak * 56},${8 + sample.t * 112}`);
  return { left, right, points: [...leftEdge, ...rightEdge.reverse()].join(" ") };
}

function isCoordinate(value: unknown): value is number {
  return typeof value === "number" && Math.abs(value) <= MAX_COORDINATE;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function readLine(coords: unknown) {
  if (!Array.isArray(coords) || coords.length < 4 || coords.length % 2 !== 0) return null;
  const points: Point[] = [];
  for (let index = 0; index < coords.length; index += 2) {
    const x: unknown = coords[index];
    const y: unknown = coords[index + 1];
    if (!isCoordinate(x) || !isCoordinate(y)) return null;
    points.push({ x, y });
  }
  return points.some(({ x, y }) => x !== coords[0] || y !== coords[1]) ? points : null;
}

function compareLines(data: Record<string, unknown>) {
  const original = readLine(data.originalPoints);
  const simplified = readLine(data.simplifiedPoints);
  if (!original || !simplified || simplified.length > original.length) return null;
  const both = [...original, ...simplified];
  const xs = both.map(({ x }) => x);
  const ys = both.map(({ y }) => y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  // 가로선과 세로선은 길이가 있는 축만으로 배율을 정한다.
  const scale = Math.min(224 / (maxX - minX), 44 / (maxY - minY));
  if (!Number.isFinite(scale)) return null;
  const project = (points: readonly Point[], centerY: number) => points.map(({ x, y }) => ({
    x: 120 + (x - (minX + maxX) / 2) * scale,
    y: centerY + (y - (minY + maxY) / 2) * scale,
  }));
  return [project(original, 30), project(simplified, 90)] as const;
}

export function StudioExpandedBrushPreview({ loaderId, preview }: PreviewProps) {
  const bt = useBilingual("studio.expandedBrushPreview");
  const data = readPreview(preview);
  if (!data) return null;

  if (loaderId === "screentone-live-mask-engine" || loaderId === "vector-mask-engine") {
    const { alphaHex } = data;
    if (typeof alphaHex !== "string" || !/^[0-9a-f]{512}$/iu.test(alphaHex)) return null;
    const alpha = Array.from({ length: 256 }, (_, index) => Number.parseInt(alphaHex.slice(index * 2, index * 2 + 2), 16));
    const average = Math.round(alpha.reduce((sum, byte) => sum + byte, 0) * 1000 / (255 * alpha.length)) / 10;
    const title = loaderId === "screentone-live-mask-engine"
      ? bt("스크린톤 미리보기", "Screentone preview")
      : bt("벡터 마스크 미리보기", "Vector mask preview");
    const summary = formatI18nTemplate(bt("16 × 16 px · 평균 불투명도 {average}%", "16 × 16 px · Average opacity {average}%"), { average });
    return (
      <PreviewFigure title={title} summary={summary} viewBox="0 0 16 16">
        <g fill="currentColor" shapeRendering="crispEdges">
          {alpha.map((byte, index) => (
            <rect key={index} x={index % 16} y={Math.floor(index / 16)} width={1} height={1} fillOpacity={byte / 255} />
          ))}
        </g>
      </PreviewFigure>
    );
  }

  if (loaderId === "variable-width-tool-engine") {
    const profile = widthProfile(data.samples);
    if (!profile) return null;
    const { left, right } = profile;
    const summary = formatI18nTemplate(bt("왼쪽 최대 {left}px · 오른쪽 최대 {right}px", "Left max {left}px · Right max {right}px"), { left, right });
    return (
      <PreviewFigure title={bt("선폭 미리보기", "Stroke width preview")} summary={summary} viewBox="0 0 128 128">
        <polygon points={profile.points} className="fill-accent/60" />
        <line x1={64} x2={64} y1={4} y2={124} stroke="currentColor" strokeDasharray="3 3" />
      </PreviewFigure>
    );
  }

  if (loaderId === "vector-surgery-engine") {
    const lines = compareLines(data);
    if (!lines) return null;
    const summary = formatI18nTemplate(
      bt("원본 점 {before}개(위) · 단순화 후 {after}개(아래)", "Original above ({before} points) · Simplified below ({after} points)"),
      { before: lines[0].length, after: lines[1].length },
    );
    return (
      <PreviewFigure title={bt("선 단순화 미리보기", "Line simplification preview")} summary={summary} viewBox="0 0 240 120">
        {lines.map((line, row) => (
          <g key={row} className={row === 0 ? "text-fg-2" : "text-accent"}>
            <polyline points={line.map(({ x, y }) => `${x},${y}`).join(" ")} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" fill="none" />
            {line.map(({ x, y }, index) => <circle key={index} cx={x} cy={y} r={3} fill="currentColor" />)}
          </g>
        ))}
      </PreviewFigure>
    );
  }
  return null;
}
