/**
 * 만들기 단계 글리프 표(160×120). 판 망점 면 하나 + 먹 굵기 두 단계 이상, 사람 0 — 물건이 주인공이다.
 */
import type { ReactElement } from "react";

import { printSketchPaint } from "../core/print-tone";
import { Sheet, TextLines } from "./stage-glyph-kit";
import { GW, INK, PAPER, inkTone, line, plateTone, taper } from "./stage-glyph-paint";
import type { MakeGlyphId, StageGlyphProps } from "./sequence-types";

const BALLOON = "M62 84A56 34 0 1 1 82 86L48 110Z";
const BURST = "M80.0 8.4L89.3 29.5L108.0 18.2L105.5 37.1L132.4 33.2L114.8 50.4L136.0 58.0L114.8 65.6L132.4 82.8L105.5 78.9L108.0 97.8L89.3 86.5L80.0 107.6L70.7 86.5L52.0 97.8L54.5 78.9L27.6 82.8L45.2 65.6L24.0 58.0L45.2 50.4L27.6 33.2L54.5 37.1L52.0 18.2L70.7 29.5Z";
const WAVE = [6, 14, 22, 10, 30, 18, 8, 26, 34, 16, 10, 22, 6, 12];

export const STAGE_GLYPHS_MAKE: Readonly<Record<MakeGlyphId, (props: StageGlyphProps) => ReactElement>> = {
  plan: ({ defsId }) => (
    <>
      <Sheet x={22} y={16} w={96} h={88} fold={14} />
      <path d="M32 34v50M47 34v50M62 34v50M77 34v50M92 34v50M32 34h60M32 46.5h60M32 59h60M32 71.5h60M32 84h60" {...line(GW.hair)} />
      <path d={taper(34, 96, 88, 92, 2.6, -2)} fill={INK} />
      <path d="M94 40h44v32h-44Z" fill={plateTone(defsId, 4)} />
      <path d="M94 40h44v32h-44Z" {...line(GW.line)} />
      <path d="M102 50h28M102 60h18" {...line(GW.line)} />
    </>
  ),
  script: ({ defsId }) => (
    <>
      <Sheet x={40} y={12} w={88} h={94} weight={GW.line} />
      <Sheet x={26} y={22} w={88} h={90} fold={12} />
      <path d="M34 63h64v10H34Z" fill={plateTone(defsId, 4)} />
      <path d="M36 38h12M36 68h12M36 98h12" {...line(GW.bold)} />
      <TextLines x={54} y={38} w={46} n={7} gap={10} />
    </>
  ),
  storyboard: ({ defsId }) => (
    <>
      <Sheet x={46} y={6} w={68} h={108} weight={GW.line} />
      <path d="M54 46h52v30H54Z" fill={plateTone(defsId, 4)} />
      <path d="M54 14h52v26H54ZM54 46h52v30H54ZM54 82h52v24H54Z" {...line(GW.bold)} />
      <path d="M58 33h44M64 31q6-10 12 0M60 96h40M66 90l8 8 8-8" {...line(GW.hair)} />
      <path d={taper(62, 70, 98, 52, 3, -3)} fill={INK} />
      <path d={taper(30, 20, 30, 96, 3)} fill={INK} />
      <path d="M24 92l6 10 6-10" {...line(GW.line)} />
      <ellipse cx={132} cy={28} rx={12} ry={8} {...line(GW.line)} fill={PAPER} />
    </>
  ),
  "character-sheet": ({ defsId }) => (
    <>
      <Sheet x={18} y={14} w={124} h={92} />
      <path d="M28 24h56v12H28Z" {...line(GW.hair)} />
      <path d="M33 30h30" {...line(GW.line)} />
      <path d="M96 24h12v12H96Z" fill={plateTone(defsId, 5)} />
      <path d="M110 24h12v12h-12Z" fill={inkTone(defsId, 3)} />
      <path d="M96 24h12v12H96ZM110 24h12v12h-12ZM124 24h12v12h-12Z" {...line(GW.line)} />
      <path d="M28 48h30v22H28Z" fill={plateTone(defsId, 4)} />
      <path d="M28 48h30v22H28Zm0 0l15 11 15-11M70 50l26-4v22l-26 4ZM106 48h30v22h-30Z" {...line(GW.bold)} />
      <circle cx={121} cy={59} r={4} fill={INK} />
      <path d="M28 88h104M28 84v8M54 84v8M80 84v8M106 84v8M132 84v8" {...line(GW.hair)} />
    </>
  ),
  "stage-3d": ({ defsId }) => (
    <>
      <path d="M30 72V32L80 8v40Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M80 48V8l50 24v40Z" {...line(GW.bold)} fill={inkTone(defsId, 1)} />
      <path d="M80 96l50-24-50-24-50 24Z" fill={plateTone(defsId, 3)} />
      <path d="M80 96l50-24-50-24-50 24Z" {...line(GW.line)} />
      <path d="M80 62l14 7-14 7-14-7ZM66 69v12l14 7 14-7V69M80 76v12" {...line(GW.line)} fill={PAPER} />
      <path d="M44 40l18-8M96 32l18 8" {...line(GW.hair)} />
      <path d="M8 22V8h14M152 22V8h-14M8 98v14h14M152 98v14h-14" {...line(GW.bold)} />
    </>
  ),
  sketch: ({ defsId }) => (
    <>
      <Sheet x={14} y={20} w={100} h={86} weight={GW.line} />
      <path d="M26 84c10-30 30-40 50-20s20 20 30 2M34 50c14-12 34-12 46 0" fill="none" stroke={printSketchPaint(defsId)} strokeWidth={GW.line} strokeLinecap="round" />
      <path d="M105.9 84.8L151.2 34.7 140.8 25.3 95.5 75.4Z" fill={plateTone(defsId, 4)} />
      <path d="M105.9 84.8L151.2 34.7 140.8 25.3 95.5 75.4Z" {...line(GW.bold)} />
      <path d="M90 92l15.9-7.2-10.4-9.4Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M90 92l5.9-2.7-3.8-3.5Z" fill={INK} />
      <path d="M100.7 80.1L146 30M144.5 42.1l-10.4-9.4" {...line(GW.hair)} />
    </>
  ),
  ink: ({ defsId }) => (
    <>
      <path d="M12 60h104v46H12Z" fill={plateTone(defsId, 3)} />
      <path d="M12 60h104v46H12Z" {...line(GW.line)} />
      <path d={taper(22, 94, 104, 70, 7, -6)} fill={INK} />
      <path d="M134 24l12 12 12-12-12-12Z" {...line(GW.bold)} fill={inkTone(defsId, 4)} />
      <path d="M104 68l12-34 18-10 12 12-10 18Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M104 68l22-28" {...line(GW.hair)} />
      <circle cx={127} cy={39} r={3} {...line(GW.hair)} fill={PAPER} />
    </>
  ),
  color: ({ defsId }) => (
    <>
      <path d="M20 64c18-14 52-10 78-4 8 14 6 30-2 40-24 6-54 8-72 0-8-12-10-24-4-36Z" fill={plateTone(defsId, 4)} />
      <path d="M20 64c18-14 52-10 78-4 8 14 6 30-2 40-24 6-54 8-72 0-8-12-10-24-4-36Z" {...line(GW.line)} />
      <path d="M30 70c20-6 40-6 56-2M28 86c18 4 40 4 60 0" {...line(GW.hair)} />
      <path d="M152.8 16.8L114.8 54.8 109.2 49.2 147.2 11.2Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M115.5 55.5l-8 8-7-7 8-8Z" {...line(GW.bold)} fill={inkTone(defsId, 3)} />
      <path d="M107.5 63.5Q100 78 86 84q6-14 14.5-27.5Z" fill={INK} />
    </>
  ),
  lettering: ({ defsId }) => (
    <>
      <path d={BALLOON} transform="translate(7 7)" fill={plateTone(defsId, 4)} />
      <path d={BALLOON} {...line(GW.bold)} fill={PAPER} />
      <path d="M50 42h56M46 53h64M58 64h40" {...line(GW.line)} />
    </>
  ),
  sfx: ({ defsId }) => (
    <>
      <path d={BURST} fill={plateTone(defsId, 4)} />
      <path d={BURST} {...line(GW.line)} />
      <path d={taper(56, 40, 70, 82, 5, 4)} fill={INK} />
      <path d={taper(80, 34, 94, 80, 5, -3)} fill={INK} />
      <path d={taper(104, 44, 112, 70, 4, 2)} fill={INK} />
      <circle cx={113} cy={80} r={3.4} fill={INK} />
      <path d="M8 18l16 12M152 102l-14-10M150 16l-14 12M10 100l14-10" {...line(GW.hair)} />
    </>
  ),
  sound: ({ defsId }) => (
    <>
      <Sheet x={14} y={24} w={132} h={72} />
      <path d="M22 54h116v12H22Z" fill={plateTone(defsId, 3)} />
      {WAVE.map((height, index) => (
        <path key={index} d={`M${26 + index * 8} ${60 - height / 2}v${height}`} {...line(height > 24 ? GW.bold : GW.line)} />
      ))}
      <path d="M22 88h40" {...line(GW.hair)} />
    </>
  ),
  "review-pin": ({ defsId }) => (
    <>
      <Sheet x={16} y={18} w={110} h={90} fold={14} />
      <path d="M28 30h84v40H28Z" {...line(GW.hair)} />
      <TextLines x={28} y={80} w={72} n={3} gap={8} />
      <path d="M52 46c10-14 44-12 48 2 4 14-30 20-46 12-8-4-10-10-2-16" {...line(GW.bold)} />
      <path d="M104 46L92 62" {...line(GW.bold)} />
      <circle cx={114} cy={34} r={14} fill={plateTone(defsId, 5)} />
      <circle cx={114} cy={34} r={14} {...line(GW.bold)} />
      <path d="M106 30a8 8 0 0 1 6-6" {...line(GW.hair)} />
    </>
  ),
  preflight: ({ defsId }) => (
    <>
      <path d="M26 18h108v84H26Z" fill={plateTone(defsId, 2)} />
      <Sheet x={36} y={26} w={88} h={68} />
      <path d="M36 4v12M124 4v12M36 106v12M124 106v12M6 26h14M140 26h14M6 94h14M140 94h14" {...line(GW.line)} />
      <path d="M62 60l12 12 24-26" {...line(GW.bold)} />
      <circle cx={80} cy={10} r={5} {...line(GW.hair)} />
      <path d="M72 10h16M80 2v16" {...line(GW.hair)} />
    </>
  ),
  save: ({ defsId }) => (
    <>
      <Sheet x={14} y={56} w={132} h={52} />
      <path d="M66 66h40v32H66Z" fill={plateTone(defsId, 5)} />
      <path d="M66 66h40v32H66Z" {...line(GW.line)} />
      <path d="M70 70h32v24H70Z" {...line(GW.hair)} />
      <ellipse cx={86} cy={14} rx={12} ry={8} {...line(GW.bold)} fill={PAPER} />
      <path d="M80 20h12v14H80Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M64 34h44v14H64Z" {...line(GW.bold)} fill={inkTone(defsId, 3)} />
      <path d="M52 30H40M54 40H40M120 30h12M118 40h14" {...line(GW.hair)} />
    </>
  ),
};
