/** 캐릭터 카드의 얼굴·눈·코·입·헤어를 같은 두상과 팔레트로 그린다. */
import {
  INK, PAPER, CANVAS, RAISED, LINE_STRONG, ACCENT, ACCENT_SOFT, clamp, n, mirrorX, lighten, darken, safeColor,
} from "./character-preview-palette";

import type {
  CharacterEarGlyph, CharacterEyeLidStyle, CharacterIrisHighlight, CharacterNoseGlyph, CharacterPupilStyle,
} from "./character-sculpt-contract";
import { shortHairSketch } from "../../vrm/studio-vrm-short-hair-art";
import type { AvatarForgeBangStyle, AvatarForgeFaceParams, AvatarForgeHairStyle } from "../../vrm/studio-vrm-avatar-forge";
import type { ReactNode } from "react";

/* -------------------------------------------------------------------------- */
/* Shared face primitives                                                      */
/* -------------------------------------------------------------------------- */

/** Head outline whose width/height/cheek/chin follow the Avatar Forge face params. */
function headPath(cx: number, cy: number, w: number, h: number, cheek: number, chin: number): string {
  const top = cy - h;
  const chinY = cy + h * (0.3 + 0.6 * chin);
  const chinW = w * clamp(0.5 - (chin - 1) * 1.1, 0.3, 0.72);
  const jawW = w * (0.92 + (cheek - 0.35) * 0.4);
  return [
    `M${n(cx)} ${n(top)}`,
    `C${n(cx + w * 0.56)} ${n(top)} ${n(cx + w)} ${n(cy - h * 0.55)} ${n(cx + w)} ${n(cy - h * 0.08)}`,
    `C${n(cx + jawW)} ${n(cy + h * 0.5)} ${n(cx + chinW)} ${n(chinY)} ${n(cx)} ${n(chinY)}`,
    `C${n(cx - chinW)} ${n(chinY)} ${n(cx - jawW)} ${n(cy + h * 0.5)} ${n(cx - w)} ${n(cy - h * 0.08)}`,
    `C${n(cx - w)} ${n(cy - h * 0.55)} ${n(cx - w * 0.56)} ${n(top)} ${n(cx)} ${n(top)}`,
    "Z",
  ].join(" ");
}

function faceFeatures(cx: number, eyeY: number, eyeGap: number, scale = 1): ReactNode {
  return (
    <g fill={INK} stroke={INK} strokeLinecap="round">
      <path d={`M${n(cx - eyeGap - 4 * scale)} ${n(eyeY - 5.5 * scale)} q${n(4 * scale)} -2.6 ${n(8 * scale)} 0`} fill="none" strokeWidth={1.3} />
      <path d={`M${n(cx + eyeGap - 4 * scale)} ${n(eyeY - 5.5 * scale)} q${n(4 * scale)} -2.6 ${n(8 * scale)} 0`} fill="none" strokeWidth={1.3} />
      <ellipse cx={cx - eyeGap} cy={eyeY} rx={2.1 * scale} ry={2.7 * scale} stroke="none" />
      <ellipse cx={cx + eyeGap} cy={eyeY} rx={2.1 * scale} ry={2.7 * scale} stroke="none" />
      <path d={`M${n(cx - 1.2)} ${n(eyeY + 6 * scale)} q1.2 1.8 2.4 0`} fill="none" strokeWidth={1} opacity={0.7} />
      <path d={`M${n(cx - 3.5)} ${n(eyeY + 11 * scale)} q3.5 2.4 7 0`} fill="none" strokeWidth={1.3} />
    </g>
  );
}

function shoulders(opacity = 0.8): ReactNode {
  return (
    <path
      d="M10 100 C12 84 26 76 40 76 C54 76 68 84 70 100 Z"
      fill={RAISED}
      opacity={opacity}
      stroke={INK}
      strokeOpacity={0.35}
      strokeWidth={1}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* face-shape                                                                  */
/* -------------------------------------------------------------------------- */

export function FaceShapeArt({ face, selected, idBase = "fs" }: { readonly face: AvatarForgeFaceParams; readonly selected: boolean; readonly idBase?: string }) {
  const cx = 40;
  const cy = 49;
  const w = 20 * clamp(face.headWidth, 0.8, 1.2);
  const h = 24 * clamp(face.headHeight, 0.8, 1.2);
  const cheek = clamp(face.cheekVolume, 0, 1);
  const chin = clamp(face.chinLength, 0.8, 1.2);
  const fillId = `${idBase}-skin`;
  return (
    <>
      <defs>
        <radialGradient id={fillId} cx="44%" cy="38%" r="64%">
          <stop offset="0%" stopColor={CANVAS} />
          <stop offset="72%" stopColor={RAISED} />
          <stop offset="100%" stopColor={ACCENT_SOFT} />
        </radialGradient>
      </defs>
      <path
        d="M7 49 H12 M68 49 H73"
        fill="none"
        stroke={LINE_STRONG}
        strokeDasharray="2 2"
        strokeOpacity={0.5}
        strokeWidth={1}
      />
      <path
        d={headPath(cx, cy, w, h, cheek, chin)}
        fill={`url(#${fillId})`}
        stroke={selected ? ACCENT : INK}
        strokeLinejoin="round"
        strokeOpacity={selected ? 1 : 0.82}
        strokeWidth={1.5}
      />
      <ellipse cx={cx - w * 0.45} cy={cy + h * 0.12} rx={3.6} ry={1.9} fill={ACCENT} opacity={0.18} />
      <ellipse cx={cx + w * 0.45} cy={cy + h * 0.12} rx={3.6} ry={1.9} fill={ACCENT} opacity={0.18} />
      {faceFeatures(cx, cy - h * 0.02, w * 0.42, 0.95 + (h / 24 - 1) * 0.5)}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* eyes                                                                        */
/* -------------------------------------------------------------------------- */

interface EyeShape {
  readonly upper: string;
  readonly outline: string;
  readonly lash: number;
}

/** Local eye shape; +x is the outer corner. */
function eyeShape(lid: CharacterEyeLidStyle, hw: number, eh: number): EyeShape {
  switch (lid) {
    case "cat": {
      const upper = `M${n(-hw)} ${n(eh * 0.15)} Q${n(-hw * 0.1)} ${n(-eh * 1.1)} ${n(hw)} ${n(-eh * 0.55)}`;
      return { upper, outline: `${upper} Q${n(hw * 0.35)} ${n(eh * 0.55)} ${n(-hw)} ${n(eh * 0.15)} Z`, lash: 1.7 };
    }
    case "droopy": {
      const upper = `M${n(-hw)} ${n(-eh * 0.25)} Q${n(-hw * 0.25)} ${n(-eh * 1.15)} ${n(hw * 0.95)} ${n(eh * 0.45)}`;
      return { upper, outline: `${upper} Q${n(hw * 0.2)} ${n(eh * 0.85)} ${n(-hw)} ${n(-eh * 0.25)} Z`, lash: 1.5 };
    }
    case "sharp": {
      const upper = `M${n(-hw)} ${n(eh * 0.1)} Q${n(-hw * 0.1)} ${n(-eh * 0.85)} ${n(hw)} ${n(-eh * 0.25)}`;
      return { upper, outline: `${upper} Q${n(hw * 0.3)} ${n(eh * 0.45)} ${n(-hw)} ${n(eh * 0.1)} Z`, lash: 2.1 };
    }
    case "half-moon": {
      const upper = `M${n(-hw)} ${n(eh * 0.3)} Q0 ${n(-eh * 1.1)} ${n(hw)} ${n(eh * 0.3)}`;
      return { upper, outline: `${upper} Q0 ${n(-eh * 0.05)} ${n(-hw)} ${n(eh * 0.3)} Z`, lash: 1.9 };
    }
    case "round":
    default: {
      const upper = `M${n(-hw)} 0 Q0 ${n(-eh * 1.15)} ${n(hw)} 0`;
      return { upper, outline: `${upper} Q0 ${n(eh * 0.8)} ${n(-hw)} 0 Z`, lash: 1.5 };
    }
  }
}

export function EyesArt({
  size,
  spacing,
  tilt,
  lid,
  selected,
  idBase,
}: {
  readonly size: number;
  readonly spacing: number;
  readonly tilt: number;
  readonly lid: CharacterEyeLidStyle;
  readonly selected: boolean;
  readonly idBase: string;
}) {
  const cx = 40;
  const eyeY = 50;
  const sizeDelta = clamp(size, -1, 1);
  const hw = 5.75 * (1 + 0.35 * sizeDelta);
  const eh = 3.4 * (1 + 0.5 * sizeDelta);
  const gap = 12.5 + 5 * clamp(spacing, -1, 1);
  const angle = clamp(tilt, -1, 1) * 14;
  const shape = eyeShape(lid, hw, eh);
  const irisR = eh * 0.62;
  const lashColor = selected ? ACCENT : INK;
  const renderEye = (side: -1 | 1) => {
    const clipId = `${idBase}-eye${side === 1 ? "r" : "l"}`;
    // Right eye (viewer's right): outer corner is +x; rotate(-angle) lifts it. Left eye mirrors.
    const transform = side === 1
      ? `translate(${n(cx + gap)} ${eyeY}) rotate(${n(-angle)})`
      : `translate(${n(cx - gap)} ${eyeY}) rotate(${n(angle)}) scale(-1 1)`;
    return (
      <g key={side} transform={transform}>
        <clipPath id={clipId}>
          <path d={shape.outline} />
        </clipPath>
        <path d={`M${n(-hw * 1.05)} ${n(-eh * 2.1)} Q0 ${n(-eh * 2.75)} ${n(hw * 1.1)} ${n(-eh * 1.95)}`} fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1.7} />
        <path d={shape.outline} fill={lid === "half-moon" ? INK : CANVAS} fillOpacity={lid === "half-moon" ? 0.85 : 1} stroke={INK} strokeOpacity={0.65} strokeWidth={0.8} />
        {lid === "half-moon" ? null : (
          <g clipPath={`url(#${clipId})`}>
            <circle cx={hw * 0.05} cy={0} r={irisR} fill={INK} fillOpacity={0.82} />
            <circle cx={hw * 0.05} cy={0} r={irisR * 0.45} fill={INK} />
            <circle cx={hw * 0.05 - irisR * 0.38} cy={-irisR * 0.38} r={irisR * 0.26} fill={PAPER} />
          </g>
        )}
        <path d={shape.upper} fill="none" stroke={lashColor} strokeLinecap="round" strokeWidth={shape.lash} />
      </g>
    );
  };
  return (
    <>
      <path d={headPath(cx, 52, 24, 28, 0.35, 1)} fill={RAISED} stroke={INK} strokeOpacity={0.5} strokeWidth={1.2} />
      {renderEye(-1)}
      {renderEye(1)}
      <path d="M38.8 59.5 q1.2 1.8 2.4 0" fill="none" opacity={0.6} stroke={INK} strokeLinecap="round" strokeWidth={1} />
      <path d="M36.5 67.5 q3.5 2.2 7 0" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1.2} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* irises                                                                      */
/* -------------------------------------------------------------------------- */

function starPath(cx: number, cy: number, r: number): string {
  const inner = r * 0.36;
  return [
    `M${n(cx)} ${n(cy - r)}`,
    `L${n(cx + inner)} ${n(cy - inner)}`,
    `L${n(cx + r)} ${n(cy)}`,
    `L${n(cx + inner)} ${n(cy + inner)}`,
    `L${n(cx)} ${n(cy + r)}`,
    `L${n(cx - inner)} ${n(cy + inner)}`,
    `L${n(cx - r)} ${n(cy)}`,
    `L${n(cx - inner)} ${n(cy - inner)}`,
    "Z",
  ].join(" ");
}

export function IrisesArt({
  irisSize,
  color,
  highlight,
  pupil,
  selected,
  idBase,
}: {
  readonly irisSize: number;
  readonly color: string;
  readonly highlight: CharacterIrisHighlight;
  readonly pupil: CharacterPupilStyle;
  readonly selected: boolean;
  readonly idBase: string;
}) {
  const cx = 40;
  const cy = 51;
  const eh = 16;
  const delta = clamp(irisSize, -1, 1);
  const r = 11.5 * (1 + 0.45 * delta);
  const base = safeColor(color);
  const ring = darken(color, 0.55);
  const core = lighten(color, 0.16);
  const pupilColor = darken(color, 0.78);
  const glint = lighten(color, 0.9);
  const clipId = `${idBase}-iris`;
  const upper = `M13 ${cy} Q${cx} ${n(cy - eh * 1.2)} 67 ${cy}`;
  const outline = `${upper} Q${cx} ${n(cy + eh * 0.85)} 13 ${cy} Z`;
  return (
    <>
      <clipPath id={clipId}>
        <path d={outline} />
      </clipPath>
      <path d="M17 28 Q40 18 63 28" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={2} />
      <path d={outline} fill={CANVAS} stroke={INK} strokeOpacity={0.6} strokeWidth={0.9} />
      {Math.abs(delta) > 0.02 ? (
        <circle cx={cx} cy={cy} r={11.5} fill="none" stroke={LINE_STRONG} strokeDasharray="2 2.2" strokeWidth={1} />
      ) : null}
      <g clipPath={`url(#${clipId})`}>
        <circle cx={cx} cy={cy} r={r} fill={base} stroke={ring} strokeWidth={1.3} />
        <circle cx={cx} cy={cy} r={r * 0.68} fill={core} fillOpacity={0.85} />
        {pupil === "vertical" ? (
          <ellipse cx={cx} cy={cy} rx={r * 0.17} ry={r * 0.68} fill={pupilColor} />
        ) : (
          <circle cx={cx} cy={cy} r={r * 0.42} fill={pupilColor} />
        )}
        {highlight === "basic" ? (
          <>
            <circle cx={cx - r * 0.38} cy={cy - r * 0.38} r={r * 0.28} fill={glint} />
            <circle cx={cx + r * 0.32} cy={cy + r * 0.36} r={r * 0.12} fill={glint} fillOpacity={0.9} />
          </>
        ) : null}
        {highlight === "star" ? (
          <>
            <path d={starPath(cx - r * 0.34, cy - r * 0.34, r * 0.4)} fill={glint} />
            <circle cx={cx + r * 0.36} cy={cy + r * 0.34} r={r * 0.12} fill={glint} fillOpacity={0.9} />
          </>
        ) : null}
        {highlight === "soft" ? (
          <>
            <circle cx={cx - r * 0.36} cy={cy - r * 0.34} r={r * 0.32} fill={glint} fillOpacity={0.55} />
            <circle cx={cx + r * 0.3} cy={cy + r * 0.38} r={r * 0.2} fill={glint} fillOpacity={0.4} />
          </>
        ) : null}
      </g>
      <path d={upper} fill="none" stroke={selected ? ACCENT : INK} strokeLinecap="round" strokeWidth={2.4} />
      <path d={`M13 ${cy} Q${cx} ${n(cy + eh * 0.85)} 67 ${cy}`} fill="none" stroke={INK} strokeLinecap="round" strokeOpacity={0.6} strokeWidth={1} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* nose                                                                       */
/* -------------------------------------------------------------------------- */

export function NoseArt({
  height,
  width,
  glyph,
  selected,
}: {
  readonly height: number;
  readonly width: number;
  readonly glyph: CharacterNoseGlyph;
  readonly selected: boolean;
}) {
  const h = clamp(height, -1, 1);
  const w = clamp(width, -1, 1);
  const tipX = glyph === "dot" ? Math.max(31, 34 - 7 * (1 + 0.75 * h)) : 34 - 7 * (1 + 0.75 * h);
  const tipY = 52 + 1.5 * h;
  const alar = 2.6 * (1 + 0.7 * w);
  let bridge: string;
  switch (glyph) {
    case "bridge":
      bridge = `L${n(tipX)} ${n(tipY)} L${n(tipX + 1.5)} ${n(tipY + 3)} Q${n(tipX + 4)} ${n(tipY + 5)} 38 58`;
      break;
    case "button":
      bridge = `C${n(tipX + 2)} ${n(tipY - 7)} ${n(tipX - 3)} ${n(tipY - 3)} ${n(tipX - 1)} ${n(tipY + 1)} C${n(tipX + 1)} ${n(tipY + 5)} ${n(tipX + 5)} ${n(tipY + 5)} 38 58`;
      break;
    case "dot":
      bridge = `Q${n(tipX + 3)} ${n(tipY - 5)} ${n(tipX + 1)} ${n(tipY)} Q${n(tipX + 3)} ${n(tipY + 3)} 38 58`;
      break;
    case "line":
    default:
      bridge = `Q${n(tipX + 3)} ${n(tipY - 6)} ${n(tipX)} ${n(tipY)} Q${n(tipX + 2)} ${n(tipY + 4)} 38 58`;
      break;
  }
  const profile = [
    "M43 14 C41 22 40.5 32 40.5 40",
    bridge,
    "C42 60 42 64 38 66 C41 68 42 70 39 73 C44 76 48 78 50 86 L66 86 C74 70 78 42 68 24 C62 14 52 10 43 14 Z",
  ].join(" ");
  return (
    <>
      <path d={profile} fill={RAISED} stroke={INK} strokeLinejoin="round" strokeWidth={1.5} />
      <path d="M44 36.5 Q49 33.5 55 36.5" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1.6} />
      <path d="M45 44 Q49 40 53 44 Q49 46.5 45 44 Z" fill={INK} fillOpacity={0.85} />
      <ellipse cx={64} cy={50} fill={RAISED} rx={3.4} ry={5.5} stroke={INK} strokeOpacity={0.7} strokeWidth={1} />
      <path
        d={`M${n(tipX + 2.5)} ${n(tipY + 2)} q${n(alar * 1.4)} -1 ${n(alar * 1.6)} 2.8`}
        fill="none"
        stroke={selected ? ACCENT : INK}
        strokeLinecap="round"
        strokeOpacity={0.85}
        strokeWidth={1.1}
      />
      {glyph === "dot" ? <circle cx={tipX + 0.5} cy={tipY + 0.5} fill={selected ? ACCENT : INK} r={1.3} /> : null}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* mouth                                                                      */
/* -------------------------------------------------------------------------- */

export function MouthArt({
  width,
  fullness,
  open,
  smile,
  selected,
}: {
  readonly width: number;
  readonly fullness: number;
  readonly open: number;
  readonly smile: number;
  readonly selected: boolean;
}) {
  const cx = 40;
  const cy = 62;
  const hw = 14.5 * (1 + 0.6 * clamp(width, -1, 1));
  const t = 3.3 * (1 + 0.9 * clamp(fullness, -1, 1));
  const lift = 10 * clamp(smile, 0, 1);
  const o = 13 * clamp(open, 0, 1);
  const isOpen = o > 0.4;
  const lx = cx - hw;
  const rx = cx + hw;
  const cornerY = cy - lift;
  const upperOuter = `M${n(lx)} ${n(cornerY)} Q${cx} ${n(cy - t - 0.6 + lift * 0.15)} ${n(rx)} ${n(cornerY)}`;
  const upperInner = isOpen
    ? `Q${cx} ${n(cy - 0.4 - o * 0.25)} ${n(lx)} ${n(cornerY)} Z`
    : `Q${cx} ${n(cy + 1.4)} ${n(lx)} ${n(cornerY)} Z`;
  const lowerOuter = `M${n(lx)} ${n(cornerY)} Q${cx} ${n(cy + t + 1.8 + o)} ${n(rx)} ${n(cornerY)}`;
  const lowerInner = isOpen
    ? `Q${cx} ${n(cy + 1.5 + o)} ${n(lx)} ${n(cornerY)} Z`
    : `Q${cx} ${n(cy + 1.4)} ${n(lx)} ${n(cornerY)} Z`;
  const opening = `M${n(lx)} ${n(cornerY)} Q${cx} ${n(cy - 0.4 - o * 0.25)} ${n(rx)} ${n(cornerY)} Q${cx} ${n(cy + 1.5 + o)} ${n(lx)} ${n(cornerY)} Z`;
  return (
    <>
      <path d="M2 -6 C4 42 18 86 40 90 C62 86 76 42 78 -6 Z" fill={RAISED} stroke={INK} strokeOpacity={0.45} strokeWidth={1.2} />
      <path d="M36 40 q4 5 8 0" fill="none" opacity={0.55} stroke={INK} strokeLinecap="round" strokeWidth={1.2} />
      {isOpen ? <path d={opening} fill={INK} fillOpacity={0.85} /> : null}
      <path d={`${upperOuter} ${upperInner}`} fill={INK} fillOpacity={0.3} />
      <path d={`${lowerOuter} ${lowerInner}`} fill={INK} fillOpacity={0.22} />
      {isOpen ? null : (
        <path d={`M${n(lx)} ${n(cornerY)} Q${cx} ${n(cy + 1.4)} ${n(rx)} ${n(cornerY)}`} fill="none" stroke={selected ? ACCENT : INK} strokeLinecap="round" strokeWidth={1.8} />
      )}
      <path d={upperOuter} fill="none" stroke={selected ? ACCENT : INK} strokeLinecap="round" strokeOpacity={0.9} strokeWidth={1.2} />
      <path d={lowerOuter} fill="none" stroke={INK} strokeLinecap="round" strokeOpacity={0.7} strokeWidth={1.1} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* ears                                                                       */
/* -------------------------------------------------------------------------- */

export function EarsArt({ size, glyph, selected }: { readonly size: number; readonly glyph: CharacterEarGlyph; readonly selected: boolean }) {
  const cx = 40;
  const cy = 52;
  const w = 19;
  const h = 23;
  const scale = 1 + 0.55 * clamp(size, -1, 1);
  const stroke = selected ? ACCENT : INK;
  return (
    <>
      {glyph === "animal" ? (
        <g fill={RAISED} stroke={stroke} strokeLinejoin="round" strokeWidth={1.4}>
          <path d="M26 41 L27 15 L41 31 Z" />
          <path d="M54 41 L53 15 L39 31 Z" />
          <path d="M29 36 L29.5 23 L37 31 Z" fill={INK} fillOpacity={0.3} stroke="none" />
          <path d="M51 36 L50.5 23 L43 31 Z" fill={INK} fillOpacity={0.3} stroke="none" />
        </g>
      ) : null}
      {glyph === "elf" ? (
        <g fill={RAISED} stroke={stroke} strokeLinejoin="round" strokeWidth={1.4}>
          <path d="M24 46 C16 42 10 36 6 30 C10 44 14 54 22 60 Z" />
          <path d="M56 46 C64 42 70 36 74 30 C70 44 66 54 58 60 Z" />
          <path d="M22 48 C16 44 12 38 10 34" fill="none" strokeOpacity={0.5} strokeWidth={0.9} />
          <path d="M58 48 C64 44 68 38 70 34" fill="none" strokeOpacity={0.5} strokeWidth={0.9} />
        </g>
      ) : null}
      {glyph === "human" ? (
        <g fill={RAISED} stroke={stroke} strokeWidth={1.4}>
          <ellipse cx={cx - w - 1.5} cy={cy + 2} rx={4 * scale} ry={7 * scale} />
          <ellipse cx={cx + w + 1.5} cy={cy + 2} rx={4 * scale} ry={7 * scale} />
          <path d={`M${n(cx - w - 2.5)} ${n(cy - 1)} q${n(-1.6 * scale)} 2 0 ${n(5 * scale)}`} fill="none" strokeOpacity={0.6} strokeWidth={0.9} />
          <path d={`M${n(cx + w + 2.5)} ${n(cy - 1)} q${n(1.6 * scale)} 2 0 ${n(5 * scale)}`} fill="none" strokeOpacity={0.6} strokeWidth={0.9} />
        </g>
      ) : null}
      <path d={headPath(cx, cy, w, h, 0.35, 1)} fill={RAISED} stroke={INK} strokeOpacity={0.75} strokeWidth={1.4} />
      {faceFeatures(cx, cy - 1, 8)}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* hair                                                                       */
/* -------------------------------------------------------------------------- */

const HAIR_CAP = "M19 50 C19 24 27 17 40 17 C53 17 61 24 61 50 Z";

function hairBackPaths(style: AvatarForgeHairStyle): readonly string[] {
  switch (style) {
    case "none":
      return [];
    case "short":
      return ["M17 54 C16 26 27 15 40 15 C53 15 64 26 63 54 Z"];
    case "pixie":
      return ["M20 50 C18 30 24 18 33 20 L36 14 L40 19 L45 13 L47 20 C56 19 62 30 60 50 Z"];
    case "bob":
      return ["M16 62 C14 30 26 14 40 14 C54 14 66 30 64 62 Q62 70 54 68 L26 68 Q18 70 16 62 Z"];
    case "wolf":
      return ["M17 52 C16 28 26 15 40 15 C54 15 64 28 63 52 L66 66 L60 62 L62 78 L55 70 L54 86 L48 74 L40 90 L32 74 L26 86 L25 70 L18 78 L20 62 L14 66 Z"];
    case "long":
      return ["M15 96 L15 44 C15 26 26 14 40 14 C54 14 65 26 65 44 L65 96 Z"];
    case "wavy":
      return ["M15 44 C15 26 26 14 40 14 C54 14 65 26 65 44 C69 54 61 62 66 72 C70 82 62 88 66 96 L14 96 C18 88 10 82 14 72 C19 62 11 54 15 44 Z"];
    case "hime":
      return ["M14 96 L14 40 C14 24 26 13 40 13 C54 13 66 24 66 40 L66 96 Z"];
    case "ponytail":
      return [HAIR_CAP, "M56 26 C70 22 76 40 70 58 C66 70 70 80 66 92 C58 80 56 66 60 54 C63 42 60 34 56 26 Z"];
    case "twintail":
      return [
        HAIR_CAP,
        "M22 40 C8 44 6 60 12 76 C14 84 10 90 12 96 C20 88 24 76 20 62 C18 52 22 46 22 40 Z",
        "M58 40 C72 44 74 60 68 76 C66 84 70 90 68 96 C60 88 56 76 60 62 C62 52 58 46 58 40 Z",
      ];
    case "half-up":
      return ["M16 96 L16 44 C16 26 26 15 40 15 C54 15 64 26 64 44 L64 96 Z"];
    case "bun":
      return [HAIR_CAP];
    case "braid":
    case "twin-braid":
      return [HAIR_CAP];
    default:
      return [HAIR_CAP];
  }
}

function hairBangPaths(style: AvatarForgeBangStyle): readonly string[] {
  switch (style) {
    case "none":
      return [];
    case "full":
      return ["M22 46 C22 30 30 21 40 21 C50 21 58 30 58 46 C54 38 50 36 47 40 L44 46 L41 38 L37 46 L34 39 C30 36 26 40 22 46 Z"];
    case "blunt":
      return ["M22 42 C22 30 30 21 40 21 C50 21 58 30 58 42 Z"];
    case "split": {
      const left = "M22 48 C22 30 30 21 40 21 L40 24 C32 28 27 38 27 50 Z";
      return [left, mirrorX(left)];
    }
    case "side-swept":
      return ["M22 50 C22 28 32 20 42 20 C52 20 58 28 58 46 C52 34 44 32 34 40 C30 44 26 48 22 50 Z"];
    case "curtain": {
      const left = "M22 56 C22 30 30 21 40 21 L38 25 C31 30 27 42 27 58 Z";
      return [left, mirrorX(left)];
    }
    default:
      return [];
  }
}

function braidPaths(x: number, direction: 1 | -1): ReactNode {
  return [0, 1, 2, 3, 4].map((index) => (
    <ellipse
      key={index}
      cx={x + direction * (index % 2 === 0 ? -1.4 : 1.4)}
      cy={52 + index * 9.5}
      rx={5 - index * 0.45}
      ry={6.6 - index * 0.35}
    />
  ));
}

export function HairArt({
  style,
  bangStyle,
  baseColor,
  tipColor,
  length,
  volume,
  selected,
  idBase,
}: {
  readonly style: AvatarForgeHairStyle;
  readonly bangStyle: AvatarForgeBangStyle;
  readonly baseColor: string;
  readonly tipColor: string;
  readonly length: number;
  readonly volume: number;
  readonly selected: boolean;
  readonly idBase: string;
}) {
  const gradientId = `${idBase}-hair`;
  const base = safeColor(baseColor);
  const tip = safeColor(tipColor, base);
  const outline = darken(baseColor, 0.45);
  const sx = 1 + (clamp(volume, 0.6, 1.6) - 1) * 0.8;
  const sy = 1 + (clamp(length, 0.5, 1.8) - 1) * 0.9;
  const backTransform = `translate(40 17) scale(${n(sx)} ${n(sy)}) translate(-40 -17)`;
  const cut = shortHairSketch(style);
  const fringe = shortHairSketch(style, bangStyle);
  const back = cut ? [cut.back] : hairBackPaths(style);
  const bangs = fringe ? [fringe.fringe] : hairBangPaths(bangStyle);
  const hairFill = `url(#${gradientId})`;
  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={base} />
          <stop offset="0.45" stopColor={base} />
          <stop offset="1" stopColor={tip} />
        </linearGradient>
      </defs>
      {shoulders(0.7)}
      <g fill={hairFill} stroke={outline} strokeLinejoin="round" strokeWidth={1.2} transform={backTransform}>
        {back.map((d) => <path key={d} d={d} />)}
        {style === "bun" ? <circle cx={40} cy={12} r={8} /> : null}
        {style === "half-up" ? <circle cx={40} cy={13} r={6} /> : null}
        {style === "braid" ? braidPaths(59, 1) : null}
        {style === "twin-braid" ? (
          <>
            {braidPaths(21, -1)}
            {braidPaths(59, 1)}
          </>
        ) : null}
      </g>
      {style === "ponytail" ? <circle cx={58} cy={28} fill={outline} r={2.6} /> : null}
      {style === "twintail" ? (
        <g fill={outline}>
          <circle cx={22} cy={42} r={2.4} />
          <circle cx={58} cy={42} r={2.4} />
        </g>
      ) : null}
      <ellipse cx={40} cy={46} fill={RAISED} rx={18.5} ry={21.5} stroke={INK} strokeOpacity={0.55} strokeWidth={1.1} />
      <g fill={INK}>
        <ellipse cx={32.5} cy={50} rx={2} ry={2.6} />
        <ellipse cx={47.5} cy={50} rx={2} ry={2.6} />
      </g>
      <path d="M36.5 60 q3.5 2.4 7 0" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1.2} />
      {style !== "none" ? (
        <g data-character-hair-front="true" fill={hairFill} stroke={outline} strokeLinejoin="round" strokeWidth={1.1}>
          {bangs.map((d) => <path key={d} d={d} />)}
          {fringe ? <path d={fringe.grain} fill="none" strokeWidth={0.8} strokeOpacity={0.55} /> : null}
          {style === "hime" ? (
            <>
              <path d="M18 42 L26 40 L26 74 L18 74 Z" />
              <path d="M54 40 L62 42 L62 74 L54 74 Z" />
            </>
          ) : null}
        </g>
      ) : null}
      {style !== "none" ? (
        <path d="M30 24 C34 20 46 19 51 22" fill="none" opacity={0.35} stroke={selected ? ACCENT : PAPER} strokeLinecap="round" strokeWidth={2.4} />
      ) : null}
    </>
  );
}

export function HairOriginalArt({ selected }: { readonly selected: boolean }) {
  return (
    <>
      {shoulders(0.7)}
      <path
        d="M17 72 L17 44 C17 24 27 14 40 14 C53 14 63 24 63 44 L63 72"
        fill="none"
        stroke={selected ? ACCENT : LINE_STRONG}
        strokeDasharray="2.4 2.4"
        strokeLinecap="round"
        strokeWidth={1.4}
      />
      <ellipse cx={40} cy={46} fill={RAISED} rx={18.5} ry={21.5} stroke={INK} strokeOpacity={0.55} strokeWidth={1.1} />
      <path d="M23 46 C25 30 32 24 40 24 C48 24 55 30 57 46" fill="none" stroke={LINE_STRONG} strokeDasharray="2 2.2" strokeWidth={1.1} />
      <g fill={INK}>
        <ellipse cx={32.5} cy={50} rx={2} ry={2.6} />
        <ellipse cx={47.5} cy={50} rx={2} ry={2.6} />
      </g>
      <path d="M36.5 60 q3.5 2.4 7 0" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1.2} />
      <path fill="none" stroke={selected ? ACCENT : INK} strokeWidth={1.65} strokeLinecap="round"
        strokeLinejoin="round" d="M36 87h5a4.5 4.5 0 0 1 0 9h-3M38 84l-3 3 3 3" />
    </>
  );
}
