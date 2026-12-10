/**
 * 나누기 단계 글리프 표(160×120). 판 망점 면 하나 + 먹 굵기 두 단계 이상, 사람 0.
 */
import type { ReactElement } from "react";

import { Sheet, TextLines } from "./stage-glyph-kit";
import { GW, INK, PAPER, inkTone, line, plateTone, taper } from "./stage-glyph-paint";
import type { ShareGlyphId, StageGlyphProps } from "./sequence-types";

const BALLOON_A = "M37.4 75.2A44 30 0 1 1 52.2 77.9L28 98Z";
const BALLOON_B = "M107.8 105.9A44 30 0 1 1 122.6 103.2L136 116Z";

export const STAGE_GLYPHS_SHARE: Readonly<Record<ShareGlyphId, (props: StageGlyphProps) => ReactElement>> = {
  "phone-scroll": ({ defsId }) => (
    <>
      <rect x={46} y={6} width={68} height={108} rx={10} {...line(GW.bold)} fill={PAPER} />
      <path d="M56 48h48v30H56Z" fill={plateTone(defsId, 4)} />
      <path d="M56 20h48v22H56ZM56 48h48v30H56ZM56 84h48v18H56Z" {...line(GW.line)} />
      <path d="M52 16h56v88H52Z" {...line(GW.hair)} />
      <ellipse cx={70} cy={31} rx={9} ry={5} {...line(GW.hair)} />
      <path d="M74 11h12" {...line(GW.bold)} />
      <path d={taper(132, 28, 132, 90, 3)} fill={INK} />
      <path d="M126 84l6 10 6-10" {...line(GW.line)} />
    </>
  ),
  "publish-schedule": ({ defsId }) => (
    <>
      <Sheet x={18} y={22} w={110} h={84} />
      <path d="M18 22h110v14H18Z" {...line(GW.bold)} fill={inkTone(defsId, 2)} />
      <path d="M84 59.3h22v23.3H84Z" fill={plateTone(defsId, 5)} />
      <path d="M40 36v70M62 36v70M84 36v70M106 36v70M18 59.3h110M18 82.6h110" {...line(GW.hair)} />
      <path d="M84 59.3h22v23.3H84Z" {...line(GW.bold)} />
      <path d="M40 14v14M64 14v14M88 14v14M112 14v14" {...line(GW.bold)} />
      <Sheet x={116} y={52} w={34} h={44} fold={8} weight={GW.line} />
      <path d="M122 66h20M122 74h14" {...line(GW.hair)} />
    </>
  ),
  "export-stack": ({ defsId }) => (
    <>
      <Sheet x={20} y={34} w={70} h={72} weight={GW.line} />
      <Sheet x={28} y={26} w={70} h={72} weight={GW.line} />
      <Sheet x={36} y={18} w={70} h={72} fold={12} />
      <path d="M44 34h46v30H44Z" fill={plateTone(defsId, 4)} />
      <path d="M44 34h46v30H44Z" {...line(GW.hair)} />
      <TextLines x={44} y={74} w={44} n={2} />
      <path d={taper(110, 60, 146, 60, 4)} fill={INK} />
      <path d="M140 52l10 8-10 8" {...line(GW.bold)} />
    </>
  ),
  handoff: ({ defsId }) => (
    <>
      <Sheet x={40} y={10} w={64} h={60} weight={GW.line} />
      <path d="M48 18h48v20H48Z" {...line(GW.hair)} />
      <path d="M20 46h110v62H20Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M20 108l55-32 55 32Z" fill={plateTone(defsId, 4)} />
      <path d="M20 108l55-32 55 32M20 46l55 38 55-38" {...line(GW.line)} />
      <circle cx={75} cy={84} r={7} {...line(GW.bold)} fill={inkTone(defsId, 4)} />
      <path d={taper(136, 72, 154, 58, 2.6)} fill={INK} />
    </>
  ),
  "task-board": ({ defsId }) => (
    <>
      <path d="M10 14h140v92H10Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M10 30h140M56.7 14v92M103.3 14v92" {...line(GW.hair)} />
      <path d="M20 22h22M66 22h22M113 22h22" {...line(GW.line)} />
      <path d="M64 38h32v18H64Z" fill={plateTone(defsId, 5)} />
      <path d="M111 38h32v18h-32Z" fill={inkTone(defsId, 2)} />
      <path d="M18 38h32v18H18ZM18 62h32v18H18ZM111 38h32v18h-32Z" {...line(GW.line)} />
      <path d="M64 38h32v18H64Z" {...line(GW.bold)} />
      <path d="M120 47l4 4 8-8" {...line(GW.hair)} />
      <circle cx={34} cy={38} r={2.4} fill={INK} />
      <circle cx={80} cy={38} r={2.4} fill={INK} />
      <circle cx={127} cy={38} r={2.4} fill={INK} />
      <path d={taper(52, 70, 70, 60, 2.2, -2)} fill={INK} />
    </>
  ),
  "market-tag": ({ defsId }) => (
    <>
      <Sheet x={18} y={40} w={78} h={66} weight={GW.line} />
      <Sheet x={26} y={32} w={78} h={66} fold={12} />
      <path d="M34 44h56v24H34Z" {...line(GW.hair)} />
      <TextLines x={34} y={78} w={50} n={2} />
      <path d="M98 40c10-6 18 2 22 14" {...line(GW.hair)} />
      <path d="M120 52h30v44h-30l-10-22Z" fill={plateTone(defsId, 5)} />
      <path d="M120 52h30v44h-30l-10-22Z" {...line(GW.bold)} />
      <circle cx={122} cy={74} r={4} {...line(GW.line)} fill={PAPER} />
      <path d="M131 68h13" {...line(GW.line)} />
      <path d="M131 80h11" {...line(GW.hair)} />
    </>
  ),
  license: ({ defsId }) => (
    <>
      <Sheet x={24} y={10} w={92} h={100} fold={14} />
      <TextLines x={34} y={30} w={62} n={5} gap={9} />
      <path d={taper(34, 92, 70, 86, 2, -3)} fill={INK} />
      <path d="M100 98l-6 18 8-4 4 8 4-20ZM114 102l4 18 4-8 8 4-8-20Z" {...line(GW.line)} fill={inkTone(defsId, 3)} />
      <circle cx={110} cy={84} r={20} fill={plateTone(defsId, 5)} />
      <circle cx={110} cy={84} r={20} {...line(GW.bold)} />
      <circle cx={110} cy={84} r={13} {...line(GW.hair)} />
    </>
  ),
  "co-draw": ({ defsId }) => (
    <>
      <Sheet x={34} y={30} w={92} h={74} />
      <path d="M44 40h72v40H44Z" fill={plateTone(defsId, 3)} />
      <path d="M44 40h72v40H44Z" {...line(GW.line)} />
      <path d={taper(50, 72, 80, 58, 3, -3)} fill={INK} />
      <path d={taper(110, 52, 82, 60, 3, 3)} fill={INK} />
      <path d="M47.3 59.3L18.1 17.2 9.9 22.8 39.1 64.9Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M50 72l-2.7-12.7-8.2 5.6Z" fill={INK} />
      <path d="M122 47l29.5-29.5-7-7L115 40Z" {...line(GW.bold)} fill={inkTone(defsId, 2)} />
      <path d="M110 52l12-5-7-7Z" fill={INK} />
    </>
  ),
  "comment-thread": ({ defsId }) => (
    <>
      <Sheet x={12} y={16} w={92} h={88} />
      <path d="M20 24h76v34H20ZM20 64h76v32H20ZM52 40l62-10M70 80l44 6" {...line(GW.hair)} />
      <circle cx={52} cy={40} r={4} fill={INK} />
      <circle cx={70} cy={80} r={4} fill={INK} />
      <path d="M112 18h40v26h-40Z" fill={plateTone(defsId, 5)} />
      <path d="M112 18h40v26h-40ZM112 72h40v26h-40Z" {...line(GW.bold)} />
      <path d="M118 27h26M118 35h18M118 81h26M118 89h18" {...line(GW.line)} />
    </>
  ),
  translate: ({ defsId }) => (
    <>
      <path d={BALLOON_B} fill={plateTone(defsId, 4)} />
      <path d={BALLOON_B} {...line(GW.line)} />
      <path d="M86 74h40M92 84h28" {...line(GW.hair)} />
      <path d={BALLOON_A} {...line(GW.bold)} fill={PAPER} />
      <path d="M32 44h22M60 44h18M38 56h34" {...line(GW.bold)} />
    </>
  ),
  "proof-sheet": ({ defsId }) => (
    <>
      <Sheet x={20} y={10} w={96} h={100} fold={12} />
      <path d="M28 44h52v10H28Z" fill={plateTone(defsId, 4)} />
      <TextLines x={30} y={28} w={68} n={7} gap={10} />
      <path d="M60 66l4-8 4 8" {...line(GW.line)} />
      <path d="M40 78h26q6 0 6 6" {...line(GW.bold)} />
      <ellipse cx={72} cy={98} rx={16} ry={7} {...line(GW.line)} />
      <path d="M122 40c14-6 22 6 14 14s-14 0-6-8" {...line(GW.bold)} />
    </>
  ),
  "archive-box": ({ defsId }) => (
    <>
      <Sheet x={34} y={14} w={62} h={50} weight={GW.line} />
      <Sheet x={48} y={8} w={62} h={50} fold={10} weight={GW.line} />
      <path d="M20 48l20-12h104" {...line(GW.line)} />
      <path d="M124 48l20-12v60l-20 12Z" {...line(GW.bold)} fill={inkTone(defsId, 2)} />
      <path d="M20 48h104v60H20Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M46 62h52v22H46Z" fill={plateTone(defsId, 5)} />
      <path d="M46 62h52v22H46Z" {...line(GW.bold)} />
      <path d="M54 73h36" {...line(GW.line)} />
      <ellipse cx={72} cy={98} rx={10} ry={3} {...line(GW.hair)} />
    </>
  ),
  showcase: ({ defsId }) => (
    <>
      <path d="M80 10L52 114M80 10l28 104" {...line(GW.bold)} />
      <path d="M80 40v74" {...line(GW.hair)} />
      <path d="M34 22h92v64H34Z" {...line(GW.bold)} fill={PAPER} />
      <path d="M42 30h76v48H42Z" fill={plateTone(defsId, 4)} />
      <path d="M42 30h76v48H42Z" {...line(GW.line)} />
      <path d={taper(48, 66, 112, 58, 3, -4)} fill={INK} />
      <path d="M40 88h80" {...line(GW.bold)} />
    </>
  ),
};
