/* eslint-disable react-refresh/only-export-components -- Pure visual-summary helpers are the preview renderer's canonical contract. */
import { useId, type ReactNode } from "react";
import { EYE_WHITE, MOUTH_COLOR, SKIN_BASE, SKIN_SHADE } from "./studio-vrm-humanoid-face-colors";
import { shortHairSketch } from "./studio-vrm-short-hair-art";

import {
  DEFAULT_AVATAR_FORGE_STATE,
  sanitizeAvatarForgeState,
  type AvatarForgeBangStyle,
  type AvatarForgeHairStyle,
  type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { avatarForgeBangNameId, avatarForgeNameNow, useAvatarForgeNames } from "./studio-vrm-avatar-forge-names-i18n";

export type StudioVrmAvatarForgePreviewVariant = "compact" | "card" | "hero";

export interface StudioVrmAvatarForgePreviewProps {
  readonly state: AvatarForgeState;
  readonly variant?: StudioVrmAvatarForgePreviewVariant;
  readonly className?: string;
  readonly label?: string;
  readonly showBody?: boolean;
}

export interface StudioVrmAvatarForgeVisualSummary {
  readonly hair: string;
  readonly bangs: string;
  readonly face: string;
  readonly body: string;
  readonly changedControls: number;
}

function almostEqual(left: number, right: number): boolean {
  return Math.abs(left - right) < 1e-6;
}

function changedNumericRecord(
  current: object,
  baseline: object,
): number {
  const currentRecord = current as Record<string, unknown>;
  const baselineRecord = baseline as Record<string, unknown>;
  let count = 0;
  for (const key of new Set([...Object.keys(currentRecord), ...Object.keys(baselineRecord)])) {
    const currentValue = currentRecord[key];
    const baselineValue = baselineRecord[key];
    if (typeof currentValue === "number" && typeof baselineValue === "number") {
      if (!almostEqual(currentValue, baselineValue)) count += 1;
    } else if (currentValue !== baselineValue) {
      count += 1;
    }
  }
  return count;
}

export function countStudioVrmAvatarForgeChanges(
  state: AvatarForgeState,
  baseline: AvatarForgeState = DEFAULT_AVATAR_FORGE_STATE,
): number {
  const current = sanitizeAvatarForgeState(state);
  const reference = sanitizeAvatarForgeState(baseline);
  let count = 0;
  count += changedNumericRecord(current.face, reference.face);
  count += changedNumericRecord(
    current.semanticFaceMorphs ?? {},
    reference.semanticFaceMorphs ?? {},
  );
  // 체형 둘레는 키마다 값으로 센다 — 정규화가 매번 새 객체를 만들어 통째로 참조 비교하면 늘 1개가 바뀐 것으로 셌다.
  const { bodyShape: currentShape, ...currentProportions } = current.proportions;
  const { bodyShape: referenceShape, ...referenceProportions } = reference.proportions;
  count += changedNumericRecord(currentProportions, referenceProportions);
  count += changedNumericRecord(currentShape ?? {}, referenceShape ?? {});
  count += changedNumericRecord(current.hair, reference.hair);
  const referenceAccents = new Map(
    (reference.faceAccents ?? []).map((accent) => [accent.id, accent] as const),
  );
  for (const accent of current.faceAccents ?? []) {
    const before = referenceAccents.get(accent.id);
    if (!before) {
      count += 1;
      continue;
    }
    if (accent.enabled !== before.enabled) count += 1;
    if (accent.color !== before.color) count += 1;
    if (!almostEqual(accent.intensity, before.intensity)) count += 1;
  }
  return count;
}

function faceShapeId(state: AvatarForgeState): string {
  const { headWidth, headHeight, cheekVolume, chinLength } = state.face;
  if (headHeight >= 1.07 && chinLength >= 1.05) return "longOval";
  if (headWidth >= 1.07 || cheekVolume >= 0.65) return "round";
  if (headWidth <= 0.94 && chinLength >= 1.06) return "sharp";
  if (cheekVolume >= 0.65) return "full";
  if (chinLength <= 0.94) return "shortChin";
  return "balanced";
}

function bodyShapeId(state: AvatarForgeState): string {
  const { shoulderWidth, torsoLength, legLength } = state.proportions;
  if (shoulderWidth >= 1.08) return "wideShoulders";
  if (legLength >= 1.08 || torsoLength >= 1.07) return "longLine";
  if (legLength <= 0.95 || torsoLength <= 0.95) return "compact";
  return "balanced";
}

/** 그리는 중이면 `useAvatarForgeNames()`를 `name`으로 넘긴다. 언어가 바뀔 때 요약도 다시 만들어진다. */
export function describeStudioVrmAvatarForgeState(
  state: AvatarForgeState,
  baseline: AvatarForgeState = DEFAULT_AVATAR_FORGE_STATE,
  name: (id: string) => string = avatarForgeNameNow,
): StudioVrmAvatarForgeVisualSummary {
  const safe = sanitizeAvatarForgeState(state);
  return Object.freeze({
    hair: name(`hair.${safe.hair.style}.label`),
    bangs: name(`${avatarForgeBangNameId(safe.hair.style, safe.hair.bangStyle)}.label`),
    face: name(`faceShape.${faceShapeId(safe)}`),
    body: name(`bodyShape.${bodyShapeId(safe)}`),
    changedControls: countStudioVrmAvatarForgeChanges(safe, baseline),
  });
}

function Braid({
  x,
  startY,
  direction = 1,
}: {
  readonly x: number;
  readonly startY: number;
  readonly direction?: 1 | -1;
}) {
  return (
    <g>
      {[0, 1, 2, 3, 4].map((index) => (
        <ellipse
          key={index}
          cx={x + direction * (index % 2 === 0 ? -2 : 2)}
          cy={startY + index * 12}
          rx={7 - index * 0.55}
          ry={9.2 - index * 0.45}
        />
      ))}
    </g>
  );
}

const SHORT_HAIR_FRAME = "translate(14 -10) scale(1.65 1.6)";

function HairBack({ style }: { readonly style: AvatarForgeHairStyle }): ReactNode {
  const sketch = shortHairSketch(style);
  if (sketch) return <path d={sketch.back} transform={SHORT_HAIR_FRAME} strokeWidth={1.25} />;
  switch (style) {
    case "none":
      return null;
    case "short":
      return (
        <path d="M43 61C44 34 56 18 77 16c18-2 33 7 40 24l5 16-9-5 3 13-12-8-4 13-10-16-11 15-8-14-12 13-3-14-13 8Z" />
      );
    case "pixie":
      return (
        <path d="M48 58c1-23 12-37 31-41 13-3 25 1 34 11l10-2-7 10 9 3-11 6 4 11-12-5-2 13-9-12-10 12-7-12-10 10-2-13-10 7Z" />
      );
    case "bob":
      return (
        <path d="M41 62C42 30 59 14 81 14c25 0 40 19 39 52l-5 38-12 13-14-5-8 11-9-11-14 5-13-13-4-42Z" />
      );
    case "long":
      return (
        <path d="M40 63C41 28 59 13 81 13c27 0 42 20 40 59l-3 83-12 19-17-10-8 17-9-17-17 10-12-19-3-92Z" />
      );
    case "hime":
      return (
        <path d="M40 61C41 27 58 13 81 13c28 0 42 21 40 58l-2 96-21 8-17-16-17 16-21-8-3-106Z" />
      );
    case "wavy":
      return (
        <path d="M39 62C41 27 59 13 81 13c27 0 42 20 40 59 6 9 5 20-1 29 8 10 7 23 0 33 7 10 4 24-6 34l-20 7-13-19-13 19-20-7c-10-10-13-24-6-34-7-10-8-23 0-33-6-9-7-20-3-39Z" />
      );
    case "ponytail":
      return (
        <>
          <path d="M43 61C44 29 60 15 81 15c24 0 39 18 37 50-9-14-21-20-37-20-15 0-28 6-38 16Z" />
          <path d="M109 42c24 4 38 21 38 43 0 18-10 28-13 42-3 13 0 25 8 38-24-7-37-27-32-51 3-16 14-27 12-44-1-10-6-20-13-28Z" />
          <circle cx="112" cy="49" r="8" />
        </>
      );
    case "twintail":
      return (
        <>
          <path d="M43 61C44 29 60 15 81 15c24 0 39 18 37 50-9-14-21-20-37-20-15 0-28 6-38 16Z" />
          <path d="M46 50C21 57 11 78 18 103c4 14 14 25 13 39-1 11-6 20-13 27 24-3 39-19 39-42 0-16-10-30-8-47 1-11 3-20-3-30Z" />
          <path d="M116 50c25 7 35 28 28 53-4 14-14 25-13 39 1 11 6 20 13 27-24-3-39-19-39-42 0-16 10-30 8-47-1-11-3-20 3-30Z" />
          <circle cx="47" cy="58" r="7" />
          <circle cx="115" cy="58" r="7" />
        </>
      );
    case "bun":
      return (
        <>
          <ellipse cx="82" cy="18" rx="24" ry="20" />
          <path d="M44 63C45 31 61 17 82 17c24 0 38 18 36 51-10-15-21-21-37-21-15 0-27 6-37 16Z" />
          <path d="M64 19c8-9 28-9 36 0-4-13-12-19-19-19-8 0-14 6-17 19Z" />
        </>
      );
    case "braid":
      return (
        <>
          <path d="M44 62C45 28 62 15 82 16c25 1 38 20 35 53-10-16-21-23-36-23-15 0-27 6-37 16Z" />
          <Braid x={113} startY={65} />
        </>
      );
    case "twin-braid":
      return (
        <>
          <path d="M44 62C45 28 62 15 82 16c25 1 38 20 35 53-10-16-21-23-36-23-15 0-27 6-37 16Z" />
          <Braid x={43} startY={65} direction={-1} />
          <Braid x={117} startY={65} />
        </>
      );
    case "wolf":
      return (
        <path d="M42 62C43 31 57 16 78 15l10 1 9 5 13-2-5 10 14 4-9 8 12 9-12 5 11 15-14 0 8 18-16-5 5 25-15-11-8 46-9-46-16 11 5-25-17 5 8-18-15 0 12-15-13-5 13-9-9-8 15-4Z" />
      );
    case "half-up":
      return (
        <>
          <path d="M41 62C42 29 59 14 81 14c27 0 41 20 40 57l-3 88-15 14-15-12-7 16-8-16-15 12-15-14-2-97Z" />
          <ellipse cx="82" cy="29" rx="17" ry="12" />
          <path d="M66 31c5-10 26-11 32-1l-5 9-11-4-11 4-5-8Z" />
        </>
      );
  }
}

function HairFrontLocks({ style }: { readonly style: AvatarForgeHairStyle }): ReactNode {
  switch (style) {
    case "short":
      return (
        <>
          <path d="M47 49c-5 11-4 25 2 35l9-6-2-22Z" />
          <path d="M115 49c5 11 4 25-2 35l-9-6 2-22Z" />
        </>
      );
    case "pixie":
      return (
        <>
          <path d="M48 48c-3 9-1 19 5 26l7-8-3-16Z" />
          <path d="M113 47c2 8 0 17-5 24l-6-8 3-14Z" />
        </>
      );
    case "bob":
      return (
        <>
          <path d="M45 50c-5 19-3 43 8 59l10-4-5-52Z" />
          <path d="M117 50c5 19 3 43-8 59l-10-4 5-52Z" />
        </>
      );
    case "hime":
      return (
        <>
          <path d="M45 48h15l-1 64-15 3Z" />
          <path d="M102 48h15l1 67-15-3Z" />
        </>
      );
    case "long":
    case "half-up":
      return (
        <>
          <path d="M45 50c-7 27-4 61 7 86l10-6-4-77Z" />
          <path d="M117 50c7 27 4 61-7 86l-10-6 4-77Z" />
        </>
      );
    case "wavy":
      return (
        <>
          <path d="M45 50c-9 18 4 28-3 43-6 14-1 29 10 43l10-8c-9-13-11-23-5-35 7-15-4-28 2-42Z" />
          <path d="M117 50c9 18-4 28 3 43 6 14 1 29-10 43l-10-8c9-13 11-23 5-35-7-15 4-28-2-42Z" />
        </>
      );
    case "wolf":
      return (
        <>
          <path d="M45 49l-8 20 12-2-6 20 15-9-2-28Z" />
          <path d="M117 49l8 20-12-2 6 20-15-9 2-28Z" />
        </>
      );
    default:
      return null;
  }
}

function HairDetailLines({ style }: { readonly style: AvatarForgeHairStyle }): ReactNode {
  const sketch = shortHairSketch(style);
  if (sketch) return <path d={sketch.grain} transform={SHORT_HAIR_FRAME} strokeWidth={0.8} />;
  switch (style) {
    case "none":
      return null;
    case "short":
      return <><path d="M52 43c9-8 19-11 30-10" /><path d="M88 31c8 2 14 6 19 13" /></>;
    case "pixie":
      return <><path d="M54 36l12-8" /><path d="M68 31l11-12" /><path d="M91 26l12 8" /></>;
    case "bob":
      return <><path d="M52 43c-3 21-1 43 5 60" /><path d="M109 43c4 21 2 43-5 60" /></>;
    case "long":
    case "hime":
      return <><path d="M50 45c-3 35-2 72 4 105" /><path d="M111 45c3 35 2 72-4 105" /></>;
    case "wavy":
      return <><path d="M50 48c-8 17 8 27 0 45s8 28 0 45" /><path d="M111 48c8 17-8 27 0 45s-8 28 0 45" /></>;
    case "ponytail":
      return <><path d="M56 39c14-8 31-8 44 0" /><path d="M121 61c15 14 10 32 2 47-7 14-6 28 3 41" /></>;
    case "twintail":
      return <><path d="M39 64c-12 18-3 32 5 45" /><path d="M123 64c12 18 3 32-5 45" /></>;
    case "bun":
      return <><path d="M66 18c9-8 23-8 32 0" /><path d="M57 40c14-8 34-8 49 0" /></>;
    case "braid":
      return <><path d="M56 39c14-8 31-8 44 0" /><path d="M111 70c7 14 6 29 0 43" /></>;
    case "twin-braid":
      return <><path d="M56 39c14-8 31-8 44 0" /><path d="M45 70c-7 14-6 29 0 43" /><path d="M115 70c7 14 6 29 0 43" /></>;
    case "wolf":
      return <><path d="M49 46l12-5-7 13 13-5" /><path d="M111 45l-11-5 6 13-12-5" /></>;
    case "half-up":
      return <><path d="M67 29c8-6 21-6 29 0" /><path d="M50 50c-3 28-1 55 5 79" /><path d="M111 50c3 28 1 55-5 79" /></>;
  }
}

function Bangs({ style }: { readonly style: AvatarForgeBangStyle }): ReactNode {
  switch (style) {
    case "none":
      return null;
    case "full":
      return <path d="M50 52c8-20 21-28 33-27 15 1 26 11 31 30-10-7-18-10-25-8l-6 18-7-18c-8-2-17 0-26 5Z" />;
    case "split":
      return <path d="M49 54c7-20 20-29 33-28l-2 27-12 18 4-30c-8 1-15 5-23 13Zm65 2c-8-20-19-29-32-30l2 27 12 18-4-30c8 2 15 7 22 15Z" />;
    case "side-swept":
      return <path d="M49 55c8-23 25-31 41-27 13 3 21 13 25 29-19-10-38-4-58 19l8-28-16 7Z" />;
    case "curtain":
      return <path d="M49 55c8-22 20-29 33-29-5 21-13 37-26 51l7-31-14 9Zm66 0c-8-22-20-29-33-29 5 21 13 37 26 51l-7-31 14 9Z" />;
    case "blunt":
      return <path d="M48 53c8-21 21-28 34-28 15 0 27 10 33 29l-8 16H57L48 53Z" />;
  }
}

function FaceAccents({ state, cx, cy, width, height }: {
  readonly state: AvatarForgeState;
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
}) {
  const accents = new Map((state.faceAccents ?? []).map((accent) => [accent.id, accent] as const));
  const blush = accents.get("blush");
  const freckles = accents.get("freckles");
  const beauty = accents.get("beauty-mark");
  return (
    <g>
      {blush?.enabled ? (
        <g fill={blush.color} opacity={0.22 + blush.intensity * 0.35}>
          <ellipse cx={cx - width * 0.29} cy={cy + height * 0.15} rx={width * 0.15} ry={height * 0.07} />
          <ellipse cx={cx + width * 0.29} cy={cy + height * 0.15} rx={width * 0.15} ry={height * 0.07} />
        </g>
      ) : null}
      {freckles?.enabled ? (
        <g fill={freckles.color} opacity={0.35 + freckles.intensity * 0.45}>
          {[-3, -2, -1, 1, 2, 3].map((index) => (
            <circle key={index} cx={cx + index * width * 0.075} cy={cy + height * (0.08 + Math.abs(index) * 0.008)} r={1.25} />
          ))}
        </g>
      ) : null}
      {beauty?.enabled ? (
        <circle
          cx={cx + width * 0.25}
          cy={cy + height * 0.24}
          fill={beauty.color}
          opacity={0.45 + beauty.intensity * 0.45}
          r="1.8"
        />
      ) : null}
    </g>
  );
}

export function StudioVrmAvatarForgePreview({
  state,
  variant = "card",
  className = "",
  label,
  showBody = true,
}: StudioVrmAvatarForgePreviewProps) {
  const name = useAvatarForgeNames();
  const safe = sanitizeAvatarForgeState(state);
  const summary = describeStudioVrmAvatarForgeState(safe, undefined, name);
  const fringe = shortHairSketch(safe.hair.style, safe.hair.bangStyle)?.fringe;
  const rawId = useId().replaceAll(":", "");
  const hairGradientId = `forge-hair-${rawId}`;
  const hairShadowId = `forge-hair-shadow-${rawId}`;
  const skinGradientId = `forge-skin-${rawId}`;
  const backgroundGradientId = `forge-bg-${rawId}`;
  const headWidth = 57 * safe.face.headWidth * (1 + (safe.face.cheekVolume - 0.35) * 0.05);
  const headHeight = 72 * safe.face.headHeight * (0.78 + safe.face.chinLength * 0.22);
  const headCx = 80;
  const headCy = 70;
  const eyeSpacing = headWidth * 0.23;
  const shoulderHalf = 35 * safe.proportions.shoulderWidth;
  const torsoHeight = 45 * safe.proportions.torsoLength;
  const shoulderY = 114 + (torsoHeight - 45) * 0.22;
  const svgHeightClass = variant === "hero"
    ? "h-44"
    : variant === "compact"
      ? "h-[4.6rem]"
      : "h-24";
  const accessibleLabel = label
    ?? name("preview", { face: summary.face, hair: summary.hair, bangs: summary.bangs, body: summary.body });

  return (
    <svg
      aria-label={accessibleLabel}
      className={`${svgHeightClass} w-full overflow-visible ${className}`}
      data-forge-preview="true"
      data-hair-style={safe.hair.style}
      data-bang-style={safe.hair.bangStyle}
      role="img"
      viewBox={showBody ? "0 0 160 200" : "18 0 124 138"}
    >
      <title>{accessibleLabel}</title>
      <defs>
        <linearGradient id={backgroundGradientId} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="var(--color-card)" />
          <stop offset="1" stopColor="var(--color-panel)" />
        </linearGradient>
        <linearGradient id={skinGradientId} x1="0.15" x2="0.85" y1="0" y2="1">
          <stop offset="0" stopColor={SKIN_BASE} />
          <stop offset="0.68" stopColor={SKIN_BASE} />
          <stop offset="1" stopColor={SKIN_SHADE} />
        </linearGradient>
        <linearGradient id={hairGradientId} x1="0" x2="0.9" y1="0" y2="1">
          <stop offset="0" stopColor={safe.hair.shadowColor ?? safe.hair.baseColor} />
          <stop offset="0.22" stopColor={safe.hair.baseColor} />
          <stop offset="0.52" stopColor={safe.hair.baseColor} />
          <stop offset="0.78" stopColor={safe.hair.tipColor} stopOpacity="0.94" />
          <stop offset="1" stopColor={safe.hair.shadowColor ?? safe.hair.tipColor} />
        </linearGradient>
        <filter id={hairShadowId} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="1.4" floodColor="var(--color-reader-canvas)" floodOpacity="0.24" stdDeviation="1.1" />
        </filter>
      </defs>

      <rect fill={`url(#${backgroundGradientId})`} height="196" rx="18" width="156" x="2" y="2" />
      {safe.hair.style !== "none" ? (
        <g
          data-forge-hair-back="true"
          data-hair-layer="back"
          fill={`url(#${hairGradientId})`}
          filter={`url(#${hairShadowId})`}
          stroke={safe.hair.shadowColor ?? safe.hair.baseColor}
          strokeLinejoin="round"
          strokeWidth="2.4"
        >
          <HairBack style={safe.hair.style} />
        </g>
      ) : null}
      {showBody && (
        <g data-forge-portrait-body="true">
          <path d="M71 90v20l-9 7 18 20 18-20-9-7V90Z" fill={SKIN_SHADE} />
          <path
            d={`M${headCx - shoulderHalf} 196v-${170 - shoulderY}Q${headCx - shoulderHalf} ${shoulderY + 4} 68 111L80 125 92 111Q${headCx + shoulderHalf} ${shoulderY + 4} ${headCx + shoulderHalf} ${shoulderY + 26}V196Z`}
            fill={safe.hair.shadowColor ?? safe.hair.baseColor}
          />
          <path d="M68 110l12 15-10 7-8-19ZM92 110l-12 15 10 7 8-19Z" fill={EYE_WHITE} />
          <path d="M80 125v71" stroke={safe.hair.tipColor} strokeWidth="1.8" />
        </g>
      )}
      <ellipse
        cx={headCx - headWidth * 0.52}
        cy={headCy + 3}
        fill={`url(#${skinGradientId})`}
        rx="5.5"
        ry="11"
        stroke={SKIN_SHADE}
        strokeWidth="1.2"
      />
      <ellipse
        cx={headCx + headWidth * 0.52}
        cy={headCy + 3}
        fill={`url(#${skinGradientId})`}
        rx="5.5"
        ry="11"
        stroke={SKIN_SHADE}
        strokeWidth="1.2"
      />
      <ellipse
        cx={headCx}
        cy={headCy}
        fill={`url(#${skinGradientId})`}
        rx={headWidth / 2}
        ry={headHeight / 2}
        stroke={SKIN_SHADE}
        strokeWidth="1.6"
      />
      {[-1, 1].map(side => (
        <g key={side} transform={`translate(${headCx + side * eyeSpacing} ${headCy - 4})`} strokeLinecap="round">
          <path d="M-6-7Q0-10 6-7" stroke={safe.hair.baseColor} fill="none" strokeWidth="1.8" />
          <path d="M-7 0Q0-8 7 0Q1 9-7 0" fill={EYE_WHITE} />
          <ellipse cy="0.6" rx="4" ry="4.7" fill={safe.hair.tipColor} />
          <ellipse cy="-0.5" rx="2.5" ry="3.5" fill={safe.hair.shadowColor ?? safe.hair.baseColor} />
          <path d="M-7 0Q0-8 7 0" fill="none" stroke={safe.hair.shadowColor ?? safe.hair.baseColor} strokeWidth="2.2" />
          <circle cx="-1.6" cy="-1.6" r="1.35" fill={EYE_WHITE} />
        </g>
      ))}
      <path d={`M${headCx - 2} ${headCy + 5}q2 3 4 0`} fill="none" stroke={SKIN_SHADE} strokeLinecap="round" strokeWidth="1.4" />
      <path d={`M${headCx - 7} ${headCy + 16}q7 ${4 + safe.face.cheekVolume * 2} 14 0`} fill="none" stroke={MOUTH_COLOR} strokeLinecap="round" strokeWidth="1.7" />
      <FaceAccents state={safe} cx={headCx} cy={headCy} width={headWidth} height={headHeight} />
      {safe.hair.style !== "none" ? (
        <>
          <g
            data-forge-hair-front="true"
            data-hair-layer="bangs"
            fill={`url(#${hairGradientId})`}
            filter={`url(#${hairShadowId})`}
            stroke={safe.hair.shadowColor ?? safe.hair.baseColor}
            strokeLinejoin="round"
            strokeWidth="2.2"
          >
            <HairFrontLocks style={safe.hair.style} />
            {fringe ? <path d={fringe} transform={SHORT_HAIR_FRAME} strokeWidth={1.1} /> : <Bangs style={safe.hair.bangStyle} />}
          </g>
          <g
            data-forge-hair-detail="true"
            fill="none"
            opacity={0.18 + safe.hair.shine * 0.34}
            stroke={EYE_WHITE}
            strokeLinecap="round"
            strokeWidth="1.5"
          >
            <HairDetailLines style={safe.hair.style} />
          </g>
          <path
            data-hair-layer="shine"
            d="M56 37c13-16 39-19 54-1"
            fill="none"
            opacity={0.22 + safe.hair.shine * 0.4}
            stroke={EYE_WHITE}
            strokeLinecap="round"
            strokeWidth="4"
          />
        </>
      ) : null}
    </svg>
  );
}
