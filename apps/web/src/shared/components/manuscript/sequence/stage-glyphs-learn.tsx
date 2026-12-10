/**
 * 배우기 단계 글리프 표(160×120). 판 망점 면 하나 + 먹 굵기 두 단계 이상, 사람 0.
 */
import type { ReactElement } from "react";

import { Sheet, TextLines } from "./stage-glyph-kit";
import { GW, INK, PAPER, inkTone, line, plateTone, taper } from "./stage-glyph-paint";
import type { LearnGlyphId, StageGlyphProps } from "./sequence-types";

const STAR = "M116.0 73.0L118.7 80.3L126.5 80.6L120.4 85.4L122.5 92.9L116.0 88.6L109.5 92.9L111.6 85.4L105.5 80.6L113.3 80.3Z";
const QUIZ_BALLOON = "M55.5 81.8A54 36 0 1 1 72.1 84L40 108Z";

export const STAGE_GLYPHS_LEARN: Readonly<Record<LearnGlyphId, (props: StageGlyphProps) => ReactElement>> = {
  "goal-sample": ({ defsId }) => (
    <>
      <Sheet x={26} y={8} w={84} h={104} />
      <path d="M34 50h68v24H34Z" fill={inkTone(defsId, 2)} />
      <path d="M34 16h68v28H34ZM34 50h68v24H34ZM34 80h68v24H34Z" {...line(GW.line)} />
      <path d="M40 36h56M48 34q8-12 16 0" {...line(GW.hair)} />
      <circle cx={116} cy={84} r={24} fill={plateTone(defsId, 5)} />
      <circle cx={116} cy={84} r={24} {...line(GW.bold)} />
      <circle cx={116} cy={84} r={18} {...line(GW.hair)} />
      <path d={STAR} {...line(GW.line)} fill={PAPER} />
    </>
  ),
  "practice-grid": ({ defsId }) => (
    <>
      <Sheet x={14} y={14} w={132} h={92} />
      <path d="M82 48h30v26H82Z" fill={plateTone(defsId, 5)} />
      <path d="M22 22v78M52 22v78M82 22v78M112 22v78M142 22v78M22 22h120M22 48h120M22 74h120M22 100h120" {...line(GW.hair)} />
      <path d={taper(27, 42, 47, 28, 2, -2)} fill={INK} />
      <path d={taper(57, 42, 77, 28, 2.4, -2)} fill={INK} />
      <path d={taper(87, 42, 107, 28, 2.6, -3)} fill={INK} />
      <path d={taper(27, 68, 47, 54, 2.4, 2)} fill={INK} />
      <path d={taper(87, 68, 107, 54, 3.4, -3)} fill={INK} />
      <path d="M82 48h30v26H82Z" {...line(GW.bold)} />
    </>
  ),
  "self-check": ({ defsId }) => (
    <>
      <rect x={30} y={12} width={100} height={104} rx={6} fill={plateTone(defsId, 3)} />
      <rect x={30} y={12} width={100} height={104} rx={6} {...line(GW.bold)} />
      <Sheet x={40} y={24} w={80} h={86} weight={GW.line} />
      <rect x={60} y={6} width={40} height={14} rx={3} {...line(GW.bold)} fill={inkTone(defsId, 4)} />
      <path d="M48 36h12v12H48ZM48 58h12v12H48ZM48 80h12v12H48Z" {...line(GW.line)} />
      <path d="M50 42l4 4 8-9M50 64l4 4 8-9" {...line(GW.bold)} />
      <path d="M66 42h44M66 64h36M66 86h40" {...line(GW.hair)} />
    </>
  ),
  "reference-clip": ({ defsId }) => (
    <>
      <Sheet x={40} y={20} w={84} h={88} weight={GW.line} />
      <Sheet x={24} y={12} w={84} h={88} fold={12} />
      <path d="M34 26h56v34H34Z" fill={plateTone(defsId, 4)} />
      <path d="M34 26h56v34H34Z" {...line(GW.line)} />
      <TextLines x={34} y={72} w={60} n={3} gap={9} />
      <path d="M44 4v26c0 6 10 6 10 0V10c0-4-6-4-6 0v18" {...line(GW.bold)} />
    </>
  ),
  "term-index": ({ defsId }) => (
    <>
      <path d="M28 26h110v76H28Z" {...line(GW.line)} fill={PAPER} />
      <path d="M70 16h24v12H70Z" fill={plateTone(defsId, 5)} />
      <path d="M40 16h24v12H40ZM100 16h24v12h-24Z" {...line(GW.line)} />
      <path d="M70 16h24v12H70Z" {...line(GW.bold)} />
      <path d="M18 40h110v70H18Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M30 56h40" {...line(GW.bold)} />
      <TextLines x={30} y={70} w={84} n={4} gap={9} />
    </>
  ),
  quiz: ({ defsId }) => (
    <>
      <path d={QUIZ_BALLOON} fill={plateTone(defsId, 4)} />
      <path d={QUIZ_BALLOON} {...line(GW.bold)} />
      <path d="M62 36c0-14 26-16 26-1 0 10-14 11-14 22" {...line(6)} />
      <circle cx={74} cy={70} r={4} fill={INK} />
      <rect x={96} y={94} width={50} height={18} rx={9} {...line(GW.line)} fill={PAPER} />
      <path d="M106 103h30" {...line(GW.hair)} />
    </>
  ),
  notes: ({ defsId }) => (
    <>
      <Sheet x={28} y={18} w={100} h={94} />
      <path d="M30 20h16v90H30Z" fill={plateTone(defsId, 3)} />
      <TextLines x={54} y={40} w={62} n={7} gap={10} />
      <path d="M44 10v16M62 10v16M80 10v16M98 10v16M116 10v16" {...line(GW.bold)} />
      <circle cx={44} cy={26} r={2.6} fill={INK} />
      <circle cx={62} cy={26} r={2.6} fill={INK} />
      <circle cx={80} cy={26} r={2.6} fill={INK} />
      <circle cx={98} cy={26} r={2.6} fill={INK} />
      <circle cx={116} cy={26} r={2.6} fill={INK} />
    </>
  ),
  gate: ({ defsId }) => (
    <>
      <path d="M10 24h62v72H10ZM88 24h62v72H88Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M18 76h46M24 70q10-14 20 0M96 80h46M104 50h30" {...line(GW.hair)} />
      <path d="M80 14v92" {...line(GW.hair)} strokeDasharray="3 3" />
      <g transform="rotate(-12 80 60)">
        <path d="M50 50h60v20H50Z" fill={plateTone(defsId, 5)} />
        <path d="M50 50h60v20H50Z" {...line(GW.bold)} />
        <circle cx={80} cy={60} r={8} {...line(GW.line)} fill={PAPER} />
        <circle cx={80} cy={60} r={4} {...line(GW.hair)} />
      </g>
    </>
  ),
  "panel-rhythm": ({ defsId }) => (
    <>
      <Sheet x={40} y={4} w={60} h={112} weight={GW.line} />
      <path d="M46 70h48v22H46Z" fill={plateTone(defsId, 4)} />
      <path d="M46 10h48v22H46ZM46 40h48v30H46ZM46 92h48v18H46Z" {...line(GW.bold)} />
      <path d="M110 32v8M110 70v22M106 32h8M106 40h8" {...line(GW.hair)} />
      <path d="M104 70h12M104 92h12" {...line(GW.line)} />
      <path d={taper(24, 14, 24, 98, 3)} fill={INK} />
      <path d="M18 92l6 10 6-10" {...line(GW.line)} />
    </>
  ),
  "path-steps": ({ defsId }) => (
    <>
      <path d="M8 110h144" {...line(GW.hair)} />
      <path d="M114 14h34v30h-34Z" fill={plateTone(defsId, 5)} />
      <path d="M12 78h28v26H12ZM46 58h28v26H46ZM80 38h28v26H80Z" {...line(GW.line)} fill={PAPER} />
      <path d="M114 14h34v30h-34Z" {...line(GW.bold)} />
      <path d="M36 74l10-8M70 54l10-8M104 34l10-8" {...line(GW.bold)} />
      <path d="M18 92h16M52 72h16M86 52h16" {...line(GW.hair)} />
    </>
  ),
  "lesson-ruler": ({ defsId }) => (
    <>
      <Sheet x={14} y={12} w={104} h={88} fold={12} />
      <path d="M24 22h60v36H24Z" fill={plateTone(defsId, 4)} />
      <path d="M24 22h60v36H24Z" {...line(GW.line)} />
      <TextLines x={24} y={70} w={70} n={2} />
      <g transform="rotate(-24 96 84)">
        <path d="M40 72h112v22H40Z" {...line(GW.bold)} fill={PAPER} />
        <path d="M48 72v10M56 72v6M64 72v10M72 72v6M80 72v10M88 72v6M96 72v10M104 72v6M112 72v10M120 72v6M128 72v10M136 72v6M144 72v10" {...line(GW.hair)} />
      </g>
    </>
  ),
  certificate: ({ defsId }) => (
    <>
      <Sheet x={16} y={14} w={128} h={88} />
      <path d="M24 22h112v72H24Z" {...line(GW.hair)} />
      <path d="M50 38h60" {...line(GW.bold)} />
      <TextLines x={44} y={52} w={72} n={2} gap={9} />
      <path d="M104 94l-6 22 8-5 5 8 3-22ZM118 95l5 21 4-8 8 4-7-20Z" {...line(GW.line)} fill={inkTone(defsId, 3)} />
      <circle cx={112} cy={82} r={16} fill={plateTone(defsId, 5)} />
      <circle cx={112} cy={82} r={16} {...line(GW.bold)} />
      <circle cx={112} cy={82} r={10} {...line(GW.hair)} />
    </>
  ),
  viewfinder: ({ defsId }) => (
    <>
      <Sheet x={12} y={20} w={110} h={86} weight={GW.line} />
      <path d="M40 36h60v44H40Z" fill={plateTone(defsId, 3)} />
      <path d="M20 78h96M28 78l18-18 14 10 20-24 22 32M86 58h10v20H86Z" {...line(GW.hair)} />
      <path d="M60 36v44M80 36v44M40 50.7h60M40 65.3h60" {...line(GW.hair)} strokeDasharray="2 3" />
      <path d="M34 30h30v8H42v24h-8Z" {...line(GW.bold)} fill={inkTone(defsId, 4)} />
      <path d="M106 86H76v-8h22V54h8Z" {...line(GW.bold)} fill={inkTone(defsId, 4)} />
      <path d={taper(126, 34, 148, 20, 2.4)} fill={INK} />
    </>
  ),
};
