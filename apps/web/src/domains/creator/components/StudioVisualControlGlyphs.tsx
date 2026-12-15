/**
 * Studio Visual Control Glyphs
 * 실시간 파라미터 상태를 직관적으로 보여주는 순수 SVG 마이크로 다이어그램 라이브러리.
 * 모든 SVG는 장식/보조 시각화로 `aria-hidden="true"`를 선언하고 시맨틱 스튜디오 토큰만 사용한다.
 */
import type { ReactElement } from "react";

import type { PuppetWarpPresetId } from "../puppet-mesh-warp/puppet-warp-mls-engine";
import type { HalftonePattern } from "../studio-halftone";
import type { VectorBrushShapeId } from "../vector-layer/vector-layer-model";

export type VectorEraserVisualMode = "intersection" | "touched" | "whole";
export type ScreentoneVisualPattern = "dot" | "crosshatch" | "line" | "stipple";

const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

// ── 1. Halftone Pattern · Invert · 0°–90° Angle Compass ─────────────────────

function renderPatternCell(
  pattern: HalftonePattern,
  cx: number,
  cy: number,
  r: number,
  fillClass: string,
  strokeClass: string,
  key: string,
): ReactElement {
  if (pattern === "line") {
    return <line key={key} x1={cx - 5.2} y1={cy} x2={cx + 5.2} y2={cy} strokeWidth={Math.max(1.2, r * 1.1)} strokeLinecap="round" className={strokeClass} />;
  }
  if (pattern === "diamond") {
    const d = r * 1.25;
    return <polygon key={key} points={`${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`} className={fillClass} />;
  }
  if (pattern === "cross") {
    const a = r * 1.25;
    return <path key={key} d={`M ${cx - a} ${cy} H ${cx + a} M ${cx} ${cy - a} V ${cy + a}`} strokeWidth={Math.max(1.25, r * 0.72)} strokeLinecap="round" className={strokeClass} />;
  }
  if (pattern === "star") {
    const s = r * 1.45;
    return <path key={key} d={`M ${cx} ${cy - s} Q ${cx} ${cy} ${cx + s} ${cy} Q ${cx} ${cy} ${cx} ${cy + s} Q ${cx} ${cy} ${cx - s} ${cy} Q ${cx} ${cy} ${cx} ${cy - s} Z`} className={fillClass} />;
  }
  return <circle key={key} cx={cx} cy={cy} r={r} className={fillClass} />;
}

export function HalftonePatternSwatchGlyph(props: {
  readonly pattern: HalftonePattern;
  readonly mode?: "cmyk" | "mono";
  readonly invert?: boolean;
  readonly dotSize?: number;
  readonly angle?: number;
  readonly strength?: number;
  readonly className?: string;
}): ReactElement {
  const { pattern, mode = "mono", invert = false, dotSize = 5, angle = 15, strength = 100, className = "h-7 w-10" } = props;
  const r = clamp(dotSize * 0.34, 1.15, 3.1);
  const bgClass = invert ? "fill-fg" : "fill-canvas";
  const fgFill = invert ? "fill-canvas" : "fill-fg";
  const fgStroke = invert ? "stroke-canvas" : "stroke-fg";
  const opacity = clamp(strength / 100, 0.25, 1);

  return (
    <svg viewBox="0 0 44 30" fill="none" aria-hidden="true" data-visual-glyph={`halftone-pattern-${pattern}`} className={`shrink-0 rounded border border-line/70 ${className}`}>
      <rect x={0} y={0} width={44} height={30} className={bgClass} />
      <g transform={`rotate(${angle} 22 15)`} opacity={opacity}>
        {[7, 17, 27, 37].map((cx) =>
          [6, 15, 24].map((cy) => {
            const key = `${cx}-${cy}`;
            if (mode === "cmyk" && !invert) {
              return (
                <g key={key}>
                  {renderPatternCell(pattern, cx - 1, cy - 0.7, r * 0.78, "fill-cool", "stroke-cool", `${key}-c`)}
                  {renderPatternCell(pattern, cx + 1, cy + 0.7, r * 0.78, "fill-bad", "stroke-bad", `${key}-m`)}
                  {renderPatternCell(pattern, cx, cy, r * 0.62, "fill-warn", "stroke-warn", `${key}-y`)}
                </g>
              );
            }
            return renderPatternCell(pattern, cx, cy, r, fgFill, fgStroke, key);
          }),
        )}
      </g>
    </svg>
  );
}

export function HalftoneInvertSwatchGlyph(props: { readonly invert: boolean; readonly pattern?: HalftonePattern }): ReactElement {
  const { invert, pattern = "circle" } = props;
  return (
    <svg viewBox="0 0 44 30" fill="none" aria-hidden="true" data-visual-glyph="halftone-invert" className="h-7 w-10 shrink-0 rounded border border-line/70">
      <rect x={0} y={0} width={22} height={30} className={invert ? "fill-canvas/70" : "fill-canvas"} />
      <rect x={22} y={0} width={22} height={30} className={invert ? "fill-fg" : "fill-fg/80"} />
      {[8, 16].map((cx) => [9, 21].map((cy) => renderPatternCell(pattern, cx, cy, 2.2, "fill-fg", "stroke-fg", `l-${cx}-${cy}`)))}
      {[28, 36].map((cx) => [9, 21].map((cy) => renderPatternCell(pattern, cx, cy, 2.2, "fill-canvas", "stroke-canvas", `r-${cx}-${cy}`)))}
      <line x1={22} y1={2} x2={22} y2={28} strokeWidth={1.2} className="stroke-accent" />
    </svg>
  );
}

export function HalftoneAngleCompassGlyph(props: { readonly angle: number; readonly mode?: "cmyk" | "mono"; readonly className?: string }): ReactElement {
  const { angle, mode = "mono", className = "size-12" } = props;
  const safeAngle = clamp(angle, 0, 90);
  const rad = (safeAngle * Math.PI) / 180;
  const cx = 10;
  const cy = 46;
  const tipX = cx + Math.cos(rad) * 34;
  const tipY = cy - Math.sin(rad) * 34;
  const cRad = (((15 + safeAngle) % 90) * Math.PI) / 180;
  const mRad = (((75 + safeAngle) % 90) * Math.PI) / 180;

  return (
    <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" data-visual-glyph="halftone-angle-compass" data-angle-deg={safeAngle} className={`shrink-0 rounded-lg border border-line/70 bg-canvas ${className}`}>
      <path d="M 10 46 H 46 M 10 46 V 10" strokeWidth={1} className="stroke-line-strong" />
      <path d="M 10 12 A 34 34 0 0 1 44 46" strokeWidth={1.2} strokeDasharray="2 2" className="stroke-fg-3/60" />
      {[0, 30, 45, 60, 90].map((deg) => {
        const rDeg = (deg * Math.PI) / 180;
        return <line key={deg} x1={cx + Math.cos(rDeg) * 30} y1={cy - Math.sin(rDeg) * 30} x2={cx + Math.cos(rDeg) * 35} y2={cy - Math.sin(rDeg) * 35} strokeWidth={deg === 45 ? 1.4 : 1} className="stroke-fg-3/70" />;
      })}
      {mode === "cmyk" ? (
        <>
          <line x1={cx} y1={cy} x2={cx + Math.cos(cRad) * 26} y2={cy - Math.sin(cRad) * 26} strokeWidth={1.4} className="stroke-cool/60" />
          <line x1={cx} y1={cy} x2={cx + Math.cos(mRad) * 26} y2={cy - Math.sin(mRad) * 26} strokeWidth={1.4} className="stroke-bad/60" />
        </>
      ) : null}
      <line x1={cx} y1={cy} x2={tipX} y2={tipY} strokeWidth={2.2} strokeLinecap="round" className="stroke-accent" />
      <circle cx={tipX} cy={tipY} r={3} className="fill-accent" />
      <circle cx={cx} cy={cy} r={2.5} className="fill-fg" />
    </svg>
  );
}

// ── 2. Fill Gap-Close Cross-Section · Anti-Bleed · <24px² Highlight Protect ─

export function FillGapAndUnderpaintGlyph(props: {
  readonly gapCloseRadiusPx: number;
  readonly expansionPx?: number;
  readonly fillColor?: string;
  readonly protectMicroHighlights?: boolean;
  readonly className?: string;
}): ReactElement {
  const { gapCloseRadiusPx, expansionPx = 1.5, fillColor, protectMicroHighlights = true, className = "h-[74px] w-full" } = props;
  const safeGap = clamp(Number.isFinite(gapCloseRadiusPx) ? gapCloseRadiusPx : 0, 0, 32);
  const gapSealed = safeGap > 0;
  const bridgeH = gapSealed ? clamp(2.4 + safeGap * 0.45, 2.4, 12) : 0;
  const fillRightX = 178 + clamp(expansionPx * 0.45, -4.5, 4.5);

  return (
    <svg viewBox="0 0 232 72" fill="none" aria-hidden="true" data-visual-glyph="fill-gap-underpaint" data-gap-radius={safeGap} data-expansion-px={expansionPx} data-micro-protect={protectMicroHighlights ? "true" : "false"} className={`rounded-lg border border-line/70 bg-panel ${className}`}>
      <rect x={4} y={4} width={108} height={64} rx={6} className="fill-canvas" />
      <path d={gapSealed ? "M 14 36 H 102 V 62 H 14 Z" : "M 14 36 H 44 L 58 14 L 72 36 H 102 V 62 H 14 Z"} fill={fillColor ?? "currentColor"} fillOpacity={fillColor ? 0.34 : 0.18} className={fillColor ? undefined : "text-accent"} />
      <line x1={14} y1={36} x2={44} y2={36} strokeWidth={4} strokeLinecap="round" className="stroke-fg" />
      <line x1={72} y1={36} x2={102} y2={36} strokeWidth={4} strokeLinecap="round" className="stroke-fg" />
      {gapSealed ? (
        <>
          <rect x={44} y={36 - bridgeH / 2} width={28} height={bridgeH} rx={bridgeH / 2} strokeWidth={1.4} strokeDasharray="3 2" className="fill-cool/25 stroke-cool" />
          <circle cx={44} cy={36} r={2.2} className="fill-cool" />
          <circle cx={72} cy={36} r={2.2} className="fill-cool" />
        </>
      ) : (
        <path d="M 58 32 V 14 M 53 19 L 58 13 L 63 19" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="stroke-warn" />
      )}
      <rect x={120} y={4} width={108} height={64} rx={6} className="fill-canvas" />
      <rect x={126} y={12} width={Math.max(12, fillRightX - 126)} height={48} rx={4} fill={fillColor ?? "currentColor"} fillOpacity={fillColor ? 0.42 : 0.24} className={fillColor ? undefined : "text-accent"} />
      <line x1={182} y1={12} x2={182} y2={60} strokeWidth={8} strokeLinecap="round" className="stroke-fg/85" />
      <line x1={182} y1={10} x2={182} y2={62} strokeWidth={1.1} strokeDasharray="2.5 2" className="stroke-accent" />
      <g>
        <circle cx={146} cy={28} r={8} strokeWidth={1.2} strokeDasharray="2 2" className={protectMicroHighlights ? "fill-none stroke-good" : "fill-none stroke-fg-3/40"} />
        <circle cx={144} cy={26} r={2.8} strokeWidth={0.8} className={protectMicroHighlights ? "fill-canvas stroke-fg/40" : "fill-fg-3/30"} />
        <circle cx={150} cy={31} r={1.6} strokeWidth={0.7} className={protectMicroHighlights ? "fill-canvas stroke-fg/40" : "fill-fg-3/30"} />
      </g>
    </svg>
  );
}

// ── 3. Vector Intersection Eraser Cards · Variable-Width Brush Ribbon ───────

export function VectorIntersectionEraserGlyph({ mode }: { readonly mode: VectorEraserVisualMode }): ReactElement {
  return (
    <svg viewBox="0 0 88 46" fill="none" aria-hidden="true" data-visual-glyph={`vector-eraser-${mode}`} className="h-11 w-full rounded-md border border-line/60 bg-canvas">
      {mode === "intersection" ? (
        <>
          <line x1={32} y1={6} x2={32} y2={40} strokeWidth={3} strokeLinecap="round" className="stroke-fg" />
          <line x1={10} y1={24} x2={32} y2={24} strokeWidth={3} strokeLinecap="round" className="stroke-fg" />
          <line x1={34} y1={24} x2={76} y2={24} strokeWidth={2.5} strokeDasharray="4 3" strokeLinecap="round" className="stroke-bad/85" />
          <circle cx={32} cy={24} r={3.6} strokeWidth={1.2} className="fill-accent stroke-canvas" />
          <circle cx={58} cy={24} r={7.5} strokeWidth={1.4} strokeDasharray="2.5 2" className="fill-bad/15 stroke-bad" />
        </>
      ) : mode === "touched" ? (
        <>
          <path d="M 10 28 C 20 18, 28 18, 35 22" strokeWidth={3.2} strokeLinecap="round" className="stroke-fg" />
          <path d="M 35 22 C 41 25, 47 25, 53 22" strokeWidth={2.4} strokeDasharray="3 2.5" className="stroke-bad/75" />
          <path d="M 53 22 C 62 18, 70 20, 78 28" strokeWidth={3.2} strokeLinecap="round" className="stroke-fg" />
          <circle cx={44} cy={23} r={9.5} strokeWidth={1.5} strokeDasharray="2.5 2" className="fill-accent/15 stroke-accent" />
        </>
      ) : (
        <>
          <path d="M 12 13 C 30 9, 54 17, 76 12" strokeWidth={2.6} strokeLinecap="round" className="stroke-fg/80" />
          <path d="M 12 33 C 32 22, 54 40, 76 28" strokeWidth={3.2} strokeDasharray="4 3" strokeLinecap="round" className="stroke-bad/85" />
          <circle cx={26} cy={29} r={7.5} strokeWidth={1.5} strokeDasharray="2.5 2" className="fill-bad/15 stroke-bad" />
        </>
      )}
    </svg>
  );
}

export function VectorBrushRibbonGlyph(props: {
  readonly shapeId: VectorBrushShapeId;
  readonly widthScale?: number;
  readonly nibAngleDeg?: number;
  readonly color?: string;
  readonly className?: string;
}): ReactElement {
  const { shapeId, widthScale = 1, nibAngleDeg = 45, color, className = "h-8 w-full" } = props;
  const safeScale = clamp(widthScale, 0.25, 3.2);
  const nibRad = (clamp(nibAngleDeg, 0, 90) * Math.PI) / 180;
  const topPts: string[] = [];
  const botPts: string[] = [];

  for (let i = 0; i <= 16; i += 1) {
    const t = i / 16;
    const x = 8 + t * 76;
    const y = 17 + Math.sin(t * Math.PI * 2) * 5.2;
    const dy = Math.cos(t * Math.PI * 2) * 5.2 * Math.PI * 2;
    const len = Math.hypot(76, dy) || 1;
    const nx = -dy / len;
    const ny = 76 / len;
    const profile =
      shapeId === "flat"
        ? 0.22 + Math.sin(t * Math.PI) * 1.15
        : shapeId === "calligraphy"
          ? 0.2 + Math.abs(Math.sin(Math.atan2(dy, 76) - nibRad)) * 1.25
          : 1;
    const halfW = clamp(2.1 * safeScale * profile, 0.55, 8.8);
    topPts.push(`${(x + nx * halfW).toFixed(1)},${(y + ny * halfW).toFixed(1)}`);
    botPts.unshift(`${(x - nx * halfW).toFixed(1)},${(y - ny * halfW).toFixed(1)}`);
  }

  return (
    <svg viewBox="0 0 92 34" fill="none" aria-hidden="true" data-visual-glyph={`vector-brush-ribbon-${shapeId}`} data-width-scale={safeScale.toFixed(2)} data-nib-angle={Math.round(nibAngleDeg)} className={`rounded border border-line/60 bg-canvas ${className}`}>
      <polygon points={[...topPts, ...botPts].join(" ")} fill={color ?? "currentColor"} className={color ? undefined : "text-fg"} />
      {shapeId === "calligraphy" ? (
        <line x1={78 - Math.cos(nibRad) * 6} y1={8 + Math.sin(nibRad) * 6} x2={78 + Math.cos(nibRad) * 6} y2={8 - Math.sin(nibRad) * 6} strokeWidth={1.6} strokeLinecap="round" className="stroke-accent" />
      ) : null}
    </svg>
  );
}

// ── 4. LT 3-Layer Stack Visual Preview (외곽선 + 먹베타 + 스크린톤 + 합성) ────

export function LtThreeLayerStackGlyph(props: {
  readonly lineThickness: number;
  readonly lineThreshold: number;
  readonly extractBlackFill: boolean;
  readonly blackFillThreshold?: number;
  readonly toneDensity: number;
  readonly screentone: boolean;
  readonly screentoneAngle?: number;
  readonly screentonePattern?: ScreentoneVisualPattern;
  readonly kelvinCssColor?: string;
  readonly className?: string;
}): ReactElement {
  const {
    lineThickness, lineThreshold, extractBlackFill, blackFillThreshold = 0.18,
    toneDensity, screentone, screentoneAngle = 45, screentonePattern = "dot", kelvinCssColor, className = "h-24 w-full",
  } = props;
  const strokeW = clamp(0.85 + lineThickness * 0.36, 0.9, 3.6);
  const detailOpacity = clamp(1.1 - lineThreshold * 1.15, 0.15, 0.95);
  const blackWidth = extractBlackFill ? clamp(10 + blackFillThreshold * 40, 12, 26) : 0;
  const dotR = clamp(0.85 + (toneDensity / 16) * 1.75, 0.9, 2.5);

  const renderToneMarks = (ox: number, oy: number, w: number, h: number, keyPrefix: string) => {
    if (!screentone) {
      return (
        <g key={`${keyPrefix}-flat`} opacity={clamp(0.2 + (toneDensity / 16) * 0.55, 0.2, 0.78)}>
          <rect x={ox} y={oy} width={w} height={h * 0.5} className="fill-fg-2/40" />
          <rect x={ox} y={oy + h * 0.5} width={w} height={h * 0.5} className="fill-fg-2/70" />
        </g>
      );
    }
    if (screentonePattern === "crosshatch") {
      return (
        <g key={`${keyPrefix}-xhatch`} opacity={0.8}>
          {[0, 7, 14, 21, 28].map((d) => (
            <g key={d}>
              <line x1={ox + d} y1={oy} x2={ox + d + 10} y2={oy + h} strokeWidth={0.9} className="stroke-fg-2" />
              <line x1={ox + d + 10} y1={oy} x2={ox + d} y2={oy + h} strokeWidth={0.75} className="stroke-fg-2/75" />
            </g>
          ))}
        </g>
      );
    }
    if (screentonePattern === "line") {
      return (
        <g key={`${keyPrefix}-line`} opacity={0.8}>
          {[4, 10, 16, 22, 28, 34].map((dy) => <line key={dy} x1={ox} y1={oy + dy} x2={ox + w} y2={oy + dy} strokeWidth={dotR * 0.75} className="stroke-fg-2" />)}
        </g>
      );
    }
    const cols = screentonePattern === "stipple" ? [4, 11, 17, 24, 31, 36] : [5, 13, 21, 29, 37];
    return (
      <g key={`${keyPrefix}-dots`} transform={`rotate(${screentoneAngle * 0.15} ${ox + w / 2} ${oy + h / 2})`}>
        {cols.map((dx, ci) =>
          [6, 14, 22, 30, 38].map((dy, ri) => (
            <circle key={`${dx}-${dy}`} cx={ox + dx + (screentonePattern === "stipple" ? (ri % 2) * 2.5 : 0)} cy={oy + dy + (screentonePattern === "stipple" ? (ci % 2) * 1.8 : 0)} r={screentonePattern === "stipple" ? dotR * 0.65 : dotR} className="fill-fg-2" />
          )),
        )}
      </g>
    );
  };

  return (
    <svg viewBox="0 0 264 84" fill="none" aria-hidden="true" data-visual-glyph="lt-three-layer-stack" data-line-thickness={lineThickness} data-extract-black-fill={extractBlackFill ? "true" : "false"} data-screentone={screentone ? "true" : "false"} data-tone-density={toneDensity} className={`rounded-xl border border-line/70 bg-canvas ${className}`}>
      <g transform="translate(8 10)">
        <rect x={0} y={0} width={52} height={62} rx={6} strokeWidth={1} className="fill-card stroke-line-strong" />
        <path d="M 10 50 V 18 L 26 10 L 42 18 V 50 Z" strokeWidth={strokeW} strokeLinejoin="round" className="stroke-fg" />
        <path d="M 26 10 V 50 M 16 26 H 23 M 29 26 H 36 M 16 36 H 23" strokeWidth={Math.max(0.7, strokeW * 0.65)} opacity={detailOpacity} className="stroke-fg-2" />
      </g>
      <path d="M 65 41 H 71 M 68 38 V 44" strokeWidth={1.5} strokeLinecap="round" className="stroke-fg-3" />
      <g transform="translate(76 10)">
        <rect x={0} y={0} width={52} height={62} rx={6} strokeWidth={1} strokeDasharray={extractBlackFill ? undefined : "3 2"} className={extractBlackFill ? "fill-card stroke-accent/70" : "fill-card/50 stroke-line"} />
        {extractBlackFill ? <path d={`M 26 12 L ${26 + Math.min(16, blackWidth * 0.65)} 19 V 50 H 26 Z`} className="fill-fg" /> : <path d="M 26 14 L 40 20 V 48 H 26 Z" strokeWidth={1.1} strokeDasharray="3 2" className="stroke-fg-3/50" />}
      </g>
      <path d="M 133 41 H 139 M 136 38 V 44" strokeWidth={1.5} strokeLinecap="round" className="stroke-fg-3" />
      <g transform="translate(144 10)">
        <rect x={0} y={0} width={52} height={62} rx={6} strokeWidth={1} className="fill-card stroke-cool/60" />
        {kelvinCssColor ? <rect x={4} y={4} width={44} height={54} rx={4} fill={kelvinCssColor} fillOpacity={0.2} /> : null}
        {renderToneMarks(6, 12, 40, 42, "tone")}
      </g>
      <path d="M 200 41 H 207 M 204 37 L 208 41 L 204 45" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="stroke-accent" />
      <g transform="translate(212 10)">
        <rect x={0} y={0} width={44} height={62} rx={6} strokeWidth={1.3} className="fill-card stroke-accent" />
        {kelvinCssColor ? <rect x={3} y={3} width={38} height={56} rx={4} fill={kelvinCssColor} fillOpacity={0.18} /> : null}
        {renderToneMarks(6, 16, 32, 34, "comp")}
        {extractBlackFill ? <path d="M 22 12 L 36 18 V 50 H 22 Z" className="fill-fg/90" /> : null}
        <path d="M 8 50 V 18 L 22 10 L 36 18 V 50 Z" strokeWidth={strokeW} strokeLinejoin="round" className="stroke-fg" />
      </g>
    </svg>
  );
}

// ── 5. Puppet Warp 4 Pose Preset Silhouettes (● Anchor Pins + → Arrows) ─────

export function PuppetPosePresetGlyph(props: { readonly presetId: PuppetWarpPresetId; readonly active?: boolean }): ReactElement {
  const { presetId, active = false } = props;
  const arrowStroke = active ? "stroke-on-accent" : "stroke-accent";
  const bodyFill = active ? "fill-on-accent/25 stroke-on-accent/90" : "fill-accent-soft stroke-fg-2";
  const anchorFill = active ? "fill-warn stroke-on-accent" : "fill-warn stroke-canvas";
  const activePinFill = active ? "fill-on-accent stroke-accent" : "fill-accent stroke-canvas";

  return (
    <svg viewBox="0 0 64 62" fill="none" aria-hidden="true" data-visual-glyph={`puppet-pose-${presetId}`} className="h-12 w-12 shrink-0">
      {presetId === "head-nod" ? (
        <>
          <path d="M 24 27 H 40 L 42 54 H 22 Z" strokeWidth={1.3} className={bodyFill} />
          <circle cx={34} cy={17} r={7.5} strokeWidth={1.4} className={bodyFill} />
          <circle cx={32} cy={27} r={2.8} strokeWidth={1.1} className={anchorFill} />
          <circle cx={32} cy={48} r={2.8} strokeWidth={1.1} className={anchorFill} />
          <circle cx={36} cy={17} r={3.1} strokeWidth={1.1} className={activePinFill} />
          <path d="M 43 10 Q 51 14 48 23 M 45 20 L 48 24 L 52 20" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={arrowStroke} />
        </>
      ) : presetId === "raise-right-arm" ? (
        <>
          <circle cx={34} cy={15} r={6.5} strokeWidth={1.3} className={bodyFill} />
          <path d="M 27 24 H 41 L 43 54 H 25 Z" strokeWidth={1.3} className={bodyFill} />
          <path d="M 27 27 L 13 13" strokeWidth={4.2} strokeLinecap="round" className={active ? "stroke-on-accent/85" : "stroke-fg-2"} />
          <path d="M 27 27 L 15 41" strokeWidth={2.5} strokeDasharray="2.5 2.5" strokeLinecap="round" className={active ? "stroke-on-accent/45" : "stroke-fg-3/60"} />
          <circle cx={34} cy={26} r={2.8} strokeWidth={1.1} className={anchorFill} />
          <circle cx={34} cy={48} r={2.8} strokeWidth={1.1} className={anchorFill} />
          <circle cx={14} cy={14} r={3.1} strokeWidth={1.1} className={activePinFill} />
          <path d="M 11 36 Q 7 25 13 18 M 9 20 L 13 17 L 15 22" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={arrowStroke} />
        </>
      ) : presetId === "dynamic-waist-bend" ? (
        <>
          <path d="M 24 44 H 38 L 40 56 H 22 Z" strokeWidth={1.3} className={bodyFill} />
          <path d="M 25 44 Q 29 30 39 20 L 47 26 Q 38 35 37 44 Z" strokeWidth={1.3} className={bodyFill} />
          <circle cx={45} cy={15} r={6.5} strokeWidth={1.3} className={bodyFill} />
          <circle cx={31} cy={50} r={3} strokeWidth={1.1} className={anchorFill} />
          <circle cx={35} cy={34} r={2.9} strokeWidth={1.1} className={activePinFill} />
          <circle cx={45} cy={15} r={2.9} strokeWidth={1.1} className={activePinFill} />
          <path d="M 17 14 Q 30 6 42 10 M 38 7 L 43 10 L 39 14" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={arrowStroke} />
        </>
      ) : (
        <>
          <path d="M 20 28 H 34 L 36 54 H 18 Z" strokeWidth={1.3} className={bodyFill} />
          <circle cx={27} cy={17} r={7} strokeWidth={1.3} className={bodyFill} />
          <path d="M 31 12 Q 44 8 54 14 Q 46 18 35 20 Z" strokeWidth={1.3} className={bodyFill} />
          <circle cx={27} cy={18} r={2.8} strokeWidth={1.1} className={anchorFill} />
          <circle cx={27} cy={38} r={2.8} strokeWidth={1.1} className={anchorFill} />
          <circle cx={51} cy={14} r={3.1} strokeWidth={1.1} className={activePinFill} />
          <path d="M 40 26 H 55 M 51 22 L 56 26 L 51 30" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={arrowStroke} />
        </>
      )}
    </svg>
  );
}
