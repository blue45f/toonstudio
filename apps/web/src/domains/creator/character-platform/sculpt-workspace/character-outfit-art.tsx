/** 캐릭터 카드의 체형, 옷과 착용 위치에 맞는 소품 도해. */
import { headPropOverlay, inkedStroke } from "./character-head-prop-art";
import { INK, PAPER, RAISED, LINE_STRONG, MUTED, ACCENT, clamp, n, lighten, darken, safeColor } from "./character-preview-palette";

import type { CharacterGarmentGlyph } from "./character-sculpt-contract";
import type { ReactNode } from "react";

/* -------------------------------------------------------------------------- */
/* body                                                                       */
/* -------------------------------------------------------------------------- */

export function BodyArt({
  headUnits,
  shoulderWidth,
  legLength,
  torsoLength,
  selected,
}: {
  readonly headUnits: number;
  readonly shoulderWidth: number;
  readonly legLength: number;
  readonly torsoLength: number;
  readonly selected: boolean;
}) {
  const units = clamp(headUnits, 2, 10);
  const top = 12;
  const bottom = 96;
  const total = bottom - top;
  const d = total / units;
  const r = d / 2;
  const cx = 46;
  const torsoWeight = 0.45 * clamp(torsoLength, 0.5, 1.5);
  const legWeight = 0.55 * clamp(legLength, 0.5, 1.5);
  const remaining = total - d;
  const torso = (remaining * torsoWeight) / (torsoWeight + legWeight);
  const legs = remaining - torso;
  const neckY = top + d;
  const hipY = neckY + torso;
  const shoulderHalf = clamp(4 + r * 0.9, 6, 14) * clamp(shoulderWidth, 0.6, 1.4);
  const hipHalf = shoulderHalf * 0.78;
  const limb = Math.max(2.4, r * 0.34);
  const ticks = Array.from({ length: Math.round(units) + 1 }, (_, index) => top + index * d);
  return (
    <>
      <g stroke={LINE_STRONG} strokeWidth={1}>
        <line x1={14} x2={14} y1={top} y2={bottom} />
        {ticks.map((y) => <line key={y} stroke={MUTED} x1={10.5} x2={17.5} y1={y} y2={y} />)}
      </g>
      <text fill={MUTED} fontSize={7} fontWeight={600} textAnchor="middle" x={14} y={8}>
        {Math.round(units)}
      </text>
      <path
        d={`M${n(cx - hipHalf * 0.55)} ${n(hipY)} L${n(cx - hipHalf * 0.62)} ${n(bottom - limb * 0.5)} M${n(cx + hipHalf * 0.55)} ${n(hipY)} L${n(cx + hipHalf * 0.62)} ${n(bottom - limb * 0.5)}`}
        fill="none"
        stroke={INK}
        strokeLinecap="round"
        strokeWidth={limb}
      />
      <path
        d={`M${n(cx - shoulderHalf)} ${n(neckY + 2)} L${n(cx - shoulderHalf - r * 0.3)} ${n(hipY + legs * 0.32)} M${n(cx + shoulderHalf)} ${n(neckY + 2)} L${n(cx + shoulderHalf + r * 0.3)} ${n(hipY + legs * 0.32)}`}
        fill="none"
        stroke={INK}
        strokeLinecap="round"
        strokeWidth={limb * 0.85}
      />
      <path
        d={`M${n(cx - shoulderHalf)} ${n(neckY + 1.5)} Q${cx} ${n(neckY - 2)} ${n(cx + shoulderHalf)} ${n(neckY + 1.5)} L${n(cx + hipHalf)} ${n(hipY)} L${n(cx - hipHalf)} ${n(hipY)} Z`}
        fill={RAISED}
        stroke={selected ? ACCENT : INK}
        strokeLinejoin="round"
        strokeWidth={1.4}
      />
      <circle cx={cx} cy={top + r} fill={RAISED} r={r} stroke={selected ? ACCENT : INK} strokeWidth={1.4} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* garment                                                                    */
/* -------------------------------------------------------------------------- */

const COAT_BODY = "M22 30 L36 26 L40 44 L44 26 L58 30 L66 42 L62 76 L56 74 L56 90 L24 90 L24 74 L18 76 L14 42 Z";
const JACKET_BODY = "M22 30 L36 26 L40 44 L44 26 L58 30 L66 40 L62 74 L56 72 L56 80 L24 80 L24 72 L18 74 L14 40 Z";
const PANTS_BODY = "M26 22 L54 22 L54 86 L43 86 L40 40 L37 86 L26 86 Z";

function lapels(color: string, ink: string): ReactNode {
  return (
    <g fill={darken(color, 0.22)} stroke={ink} strokeLinejoin="round" strokeOpacity={0.7} strokeWidth={1}>
      <path d="M36 26 L40 44 L40 60 L33 40 Z" />
      <path d="M44 26 L40 44 L40 60 L47 40 Z" />
      <path d="M38 44 L40 60 L42 44 Z" fill={PAPER} stroke="none" />
    </g>
  );
}

function buttons(x: number, ys: readonly number[], ink: string): ReactNode {
  return (
    <g fill={ink} fillOpacity={0.75}>
      {ys.map((y) => <circle key={y} cx={x} cy={y} r={1.1} />)}
    </g>
  );
}

export function GarmentArt({ glyph, color, selected }: {
  readonly glyph: CharacterGarmentGlyph;
  readonly color: string;
  readonly selected: boolean;
}): ReactNode {
  const fill = safeColor(color, RAISED);
  const ink = selected ? ACCENT : INK;
  const shade = darken(color, 0.25);
  const light = lighten(color, 0.4);
  const outline = { fill, stroke: ink, strokeLinejoin: "round" as const, strokeOpacity: 0.75, strokeWidth: 1.3 };
  const detail = { fill: "none", stroke: ink, strokeLinecap: "round" as const, strokeOpacity: 0.7, strokeWidth: 1 };
  switch (glyph) {
    case "tshirt":
      return <path d="M24 30 L34 26 Q40 32 46 26 L56 30 L66 40 L58 46 L56 42 L56 74 L24 74 L24 42 L22 46 L14 40 Z" {...outline} />;
    case "shirt":
      return (
        <>
          <path d="M24 30 L34 26 L40 34 L46 26 L56 30 L64 36 L62 70 L56 68 L56 78 L24 78 L24 68 L18 70 L16 36 Z" {...outline} />
          <path d="M34 26 L40 34 L46 26 L43 30 L40 28 L37 30 Z" fill={light} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />
          <path d="M40 34 L40 78" {...detail} />
          {buttons(40, [42, 50, 58, 66], ink)}
        </>
      );
    case "sweater":
      return (
        <>
          <path d="M22 32 L32 24 L32 20 L48 20 L48 24 L58 32 L64 40 L62 74 L56 72 L56 80 L24 80 L24 72 L18 74 L16 40 Z" {...outline} />
          <path d="M32 24 Q40 28 48 24 M28 80 L28 74 M34 80 L34 74 M40 80 L40 74 M46 80 L46 74 M52 80 L52 74" {...detail} />
        </>
      );
    case "sailor":
      return (
        <>
          <path d="M24 30 L36 26 L40 34 L44 26 L56 30 L64 40 L58 46 L56 42 L56 76 L24 76 L24 42 L22 46 L16 40 Z" {...outline} />
          <path d="M30 26 L40 44 L50 26 L54 34 L40 50 L26 34 Z" fill={light} stroke={ink} strokeLinejoin="round" strokeOpacity={0.7} strokeWidth={1} />
          <path d="M40 44 L36 62 L40 58 L44 62 Z" fill={shade} stroke={ink} strokeLinejoin="round" strokeOpacity={0.7} strokeWidth={1} />
        </>
      );
    case "tank":
      return <path d="M28 22 L34 22 L34 34 Q40 40 46 34 L46 22 L52 22 L54 44 L54 76 L26 76 L26 44 Z" {...outline} />;
    case "dress":
      return (
        <>
          <path d="M28 24 L34 24 L34 32 Q40 38 46 32 L46 24 L52 24 L54 44 L52 50 L68 88 L12 88 L28 50 L26 44 Z" {...outline} />
          <path d="M28 50 L52 50" {...detail} />
        </>
      );
    case "scrubs":
      return (
        <>
          <path d="M22 30 L34 26 L40 38 L46 26 L58 30 L66 42 L58 46 L56 42 L56 78 L24 78 L24 42 L22 46 L14 42 Z" {...outline} />
          <rect height={9} width={9} x={44} y={58} {...detail} />
        </>
      );
    case "blazer":
      return (
        <>
          <path d={JACKET_BODY} {...outline} />
          {lapels(color, ink)}
          {buttons(43, [64, 70], ink)}
        </>
      );
    case "hoodie":
      return (
        <>
          <path d="M22 32 L32 26 L48 26 L58 32 L64 42 L62 76 L56 74 L56 82 L24 82 L24 74 L18 76 L16 42 Z" {...outline} />
          <path d="M28 30 C28 16 52 16 52 30 C48 26 32 26 28 30 Z" fill={shade} stroke={ink} strokeLinejoin="round" strokeOpacity={0.7} strokeWidth={1} />
          <path d="M37 32 L36 46 M43 32 L44 46" {...detail} />
          <path d="M30 62 L50 62 L50 74 L30 74 Z" {...detail} />
        </>
      );
    case "coat":
      return (
        <>
          <path d={COAT_BODY} {...outline} />
          {lapels(color, ink)}
          {buttons(36, [64, 72, 80], ink)}
          {buttons(44, [64, 72, 80], ink)}
        </>
      );
    case "cardigan":
      return (
        <>
          <path d="M22 32 L34 26 L40 34 L46 26 L58 32 L64 42 L62 76 L56 74 L56 80 L24 80 L24 74 L18 76 L16 42 Z" {...outline} />
          <path d="M40 34 L40 80" {...detail} />
          {buttons(37.5, [44, 52, 60, 68], ink)}
        </>
      );
    case "armor":
      return (
        <>
          <path d="M24 30 L40 26 L56 30 L60 40 L56 66 L40 76 L24 66 L20 40 Z" {...outline} />
          <ellipse cx={20} cy={34} fill={shade} rx={8} ry={6} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />
          <ellipse cx={60} cy={34} fill={shade} rx={8} ry={6} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />
          <path d="M40 30 L40 72 M28 46 Q40 52 52 46" {...detail} />
        </>
      );
    case "robe":
      return (
        <>
          <path d="M26 26 L34 24 L40 32 L46 24 L54 26 L70 48 L62 54 L60 44 L62 90 L18 90 L20 44 L18 54 L10 48 Z" {...outline} />
          <path d="M30 58 L50 58 L50 62 L30 62 Z" fill={shade} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />
          <path d="M34 24 L40 32 L46 24" {...detail} />
        </>
      );
    case "labcoat":
      return (
        <>
          <path d={COAT_BODY} {...outline} />
          {lapels(color, ink)}
          <rect height={9} width={9} x={45} y={66} {...detail} />
          {buttons(43, [64, 74], ink)}
        </>
      );
    case "pleated":
      return (
        <>
          <path d="M24 24 L56 24 L64 66 L16 66 Z" {...outline} />
          <path d="M31 24 L26 66 M38 24 L36 66 M42 24 L44 66 M49 24 L54 66" {...detail} />
        </>
      );
    case "longskirt":
      return (
        <>
          <path d="M26 22 L54 22 L66 88 L14 88 Z" {...outline} />
          <path d="M34 26 L30 88 M46 26 L50 88" {...detail} />
        </>
      );
    case "shorts":
      return <path d="M24 24 L56 24 L58 52 L42 52 L40 40 L38 52 L22 52 Z" {...outline} />;
    case "pants":
      return <path d={PANTS_BODY} {...outline} />;
    case "wide":
      return <path d="M26 22 L54 22 L62 86 L42 86 L40 40 L38 86 L18 86 Z" {...outline} />;
    case "jeans":
      return (
        <>
          <path d={PANTS_BODY} {...outline} />
          <path d="M26 28 L54 28 M40 28 L40 40 M28 32 Q33 36 34 30 M52 32 Q47 36 46 30" {...detail} />
        </>
      );
    case "scrubpants":
      return (
        <>
          <path d="M24 22 L56 22 L58 86 L43 86 L40 44 L37 86 L22 86 Z" {...outline} />
          <path d="M24 28 L56 28 M40 28 L36 36 M40 28 L44 36" {...detail} />
        </>
      );
    case "sneakers":
      return (
        <>
          <path d="M14 66 L16 52 Q24 44 34 48 L52 56 Q64 58 66 66 L66 72 L14 72 Z" {...outline} />
          <path d="M14 66 L66 66 L66 72 L14 72 Z" fill={light} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />
          <path d="M26 54 L34 56 M26 59 L36 61 M28 64 L38 65" {...detail} />
        </>
      );
    case "boots":
      return (
        <>
          <path d="M22 36 L42 36 L44 56 L62 60 Q66 64 66 72 L18 72 L18 60 Z" {...outline} />
          <path d="M18 66 L66 66 M22 42 L42 42" {...detail} />
        </>
      );
    case "longboots":
      return (
        <>
          <path d="M24 18 L44 18 L46 56 L62 60 Q66 64 66 72 L18 72 L18 60 Z" {...outline} />
          <path d="M18 66 L66 66 M26 24 L44 24" {...detail} />
        </>
      );
    case "heels":
      return (
        <>
          <path d="M20 50 Q30 44 46 48 Q60 56 66 66 L66 70 L54 70 L50 64 L34 64 L30 72 L24 72 L26 64 Z" {...outline} />
          <path d="M34 64 L50 64" {...detail} />
        </>
      );
    case "loafers":
      return (
        <>
          <path d="M16 60 Q24 50 36 52 L54 58 Q64 60 66 68 L66 72 L16 72 Z" {...outline} />
          <path d="M30 54 L34 62 M38 53 L38 60 L46 62" {...detail} />
        </>
      );
    case "sandals":
      return (
        <>
          <path d="M14 66 L66 66 L66 72 L14 72 Z" {...outline} />
          <path d="M26 66 L34 54 L44 66 M44 66 L54 58 M20 66 L26 60" fill="none" stroke={ink} strokeLinecap="round" strokeOpacity={0.85} strokeWidth={1.6} />
        </>
      );
    case "clogs":
      return (
        <>
          <path d="M16 58 Q24 46 40 48 L56 54 Q66 58 66 72 L16 72 Z" {...outline} />
          <path d="M16 63 L66 63 L66 72 L16 72 Z" fill={light} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />
          <path d="M30 52 L36 60" {...detail} />
        </>
      );
    case "original":
    default:
      return (
        <>
          <path d="M40 18 Q46 18 46 24 Q46 28 40 30 L40 33" fill="none" stroke={MUTED} strokeLinecap="round" strokeWidth={1.4} />
          <path d="M40 33 L16 48 L64 48 Z" fill="none" stroke={MUTED} strokeLinejoin="round" strokeWidth={1.4} />
          <path
            d="M26 42 L34 38 Q40 44 46 38 L54 42 L62 52 L55 56 L54 52 L54 80 L26 80 L26 52 L25 56 L18 52 Z"
            fill={fill}
            fillOpacity={0.18}
            stroke={selected ? ACCENT : LINE_STRONG}
            strokeDasharray="2.4 2.4"
            strokeLinejoin="round"
            strokeWidth={1.3}
          />
        </>
      );
  }
}

/* -------------------------------------------------------------------------- */
/* prop                                                                       */
/* -------------------------------------------------------------------------- */

const ROD_PROPS = new Set(["sword", "staff", "wand", "umbrella", "torch", "mic", "pencil", "syringe", "flute", "fan", "gun"]);
const VESSEL_PROPS = new Set(["mug", "coffee", "bottle", "lollipop", "bouquet"]);

function headSilhouette(): ReactNode {
  return (
    <>
      <path d="M22 100 C24 84 32 78 40 78 C48 78 56 84 58 100 Z" fill={RAISED} opacity={0.7} />
      <rect fill={RAISED} height={12} width={10} x={35} y={68} />
      <ellipse cx={40} cy={52} fill={RAISED} rx={17} ry={20} stroke={INK} strokeOpacity={0.55} strokeWidth={1.1} />
      <g fill={INK}>
        <ellipse cx={33} cy={54} rx={1.9} ry={2.5} />
        <ellipse cx={47} cy={54} rx={1.9} ry={2.5} />
      </g>
      <path d="M37 64 q3 2.2 6 0" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1.1} />
    </>
  );
}

function bustSilhouette(): ReactNode {
  return (
    <>
      <circle cx={40} cy={20} fill={RAISED} r={9} stroke={INK} strokeOpacity={0.5} strokeWidth={1} />
      <rect fill={RAISED} height={8} width={6} x={37} y={28} />
      <path d="M16 40 C22 34 30 32 40 33 C50 32 58 34 64 40 L62 92 L18 92 Z" fill={RAISED} stroke={INK} strokeOpacity={0.55} strokeWidth={1.1} />
    </>
  );
}

function bodyPropOverlay(propId: string, fill: string, ink: string, shade: string): { readonly behind: ReactNode; readonly front: ReactNode } {
  const solid = { fill, stroke: ink, strokeLinejoin: "round" as const, strokeOpacity: 0.75, strokeWidth: 1.2 };
  switch (propId) {
    case "cape":
      return {
        behind: <path d="M18 40 C6 56 6 76 10 92 L70 92 C74 76 74 56 62 40 Z" {...solid} />,
        front: <circle cx={40} cy={37} fill={PAPER} r={2.4} stroke={ink} strokeOpacity={0.7} strokeWidth={1} />,
      };
    case "backpack":
      return {
        behind: (
          <>
            <path d="M12 40 L22 40 L22 74 L12 74 Z" {...solid} />
            <path d="M58 40 L68 40 L68 74 L58 74 Z" {...solid} />
            {inkedStroke("M34 34 Q40 29 46 34", fill, 2)}
          </>
        ),
        front: inkedStroke("M30 35 L28 72 M50 35 L52 72", fill, 4),
      };
    case "shoulderbag":
      return {
        behind: null,
        front: (
          <>
            {inkedStroke("M24 36 L58 74", fill, 3.5)}
            <rect height={14} rx={3} width={16} x={52} y={68} {...solid} />
            <path d="M52 74 L68 74" fill="none" stroke={ink} strokeOpacity={0.6} strokeWidth={1} />
          </>
        ),
      };
    case "wings":
      return {
        behind: (
          <>
            <path d="M34 40 C16 24 4 36 10 60 C4 66 12 74 20 68 C22 74 30 74 32 66 Z" {...solid} />
            <path d="M46 40 C64 24 76 36 70 60 C76 66 68 74 60 68 C58 74 50 74 48 66 Z" {...solid} />
          </>
        ),
        front: null,
      };
    case "backwing":
      return {
        behind: (
          <>
            <path d="M24 42 C10 32 2 44 10 58 L20 56 C14 50 18 46 24 48 Z" {...solid} />
            <path d="M56 42 C70 32 78 44 70 58 L60 56 C66 50 62 46 56 48 Z" {...solid} />
          </>
        ),
        front: null,
      };
    case "apron":
      return {
        behind: null,
        front: (
          <>
            <path d="M32 40 L48 40 L48 56 L60 60 L58 92 L22 92 L20 60 L32 56 Z" {...solid} />
            <path d="M32 40 C34 30 46 30 48 40" fill="none" stroke={ink} strokeOpacity={0.7} strokeWidth={1.1} />
            <rect fill="none" height={8} stroke={ink} strokeOpacity={0.6} strokeWidth={1} width={12} x={34} y={70} />
          </>
        ),
      };
    case "belt":
      return {
        behind: null,
        front: (
          <>
            <rect height={7} width={44} x={18} y={66} {...solid} />
            <rect fill={PAPER} height={11} rx={1.5} stroke={ink} strokeOpacity={0.7} strokeWidth={1} width={8} x={36} y={64} />
          </>
        ),
      };
    case "holster":
      return {
        behind: null,
        front: (
          <>
            {inkedStroke("M22 40 L58 72", fill, 3)}
            <path d="M50 66 L62 66 L60 84 L54 84 Z" {...solid} />
          </>
        ),
      };
    case "stethoscope":
      return {
        behind: null,
        front: (
          <>
            {inkedStroke("M30 36 C26 48 30 56 40 58 C50 56 54 48 50 36 M40 58 L42 72", fill, 2.2)}
            <circle cx={43} cy={76} fill={fill} r={4.5} stroke={ink} strokeOpacity={0.75} strokeWidth={1} />
            <circle cx={30} cy={36} fill={shade} r={1.8} />
            <circle cx={50} cy={36} fill={shade} r={1.8} />
          </>
        ),
      };
    case "idBadge":
      return {
        behind: null,
        front: (
          <>
            {inkedStroke("M34 34 L40 56 L46 34", fill, 1.8)}
            <rect fill={PAPER} height={10} rx={1.5} stroke={ink} strokeOpacity={0.7} strokeWidth={1} width={14} x={33} y={56} />
            <rect fill={fill} height={3} width={14} x={33} y={56} />
          </>
        ),
      };
    case "nameTag":
      return {
        behind: null,
        front: (
          <>
            <rect height={8} rx={1} width={14} x={44} y={46} {...solid} />
            <path d="M47 50 L55 50" fill="none" stroke={ink} strokeOpacity={0.5} strokeWidth={1} />
          </>
        ),
      };
    case "scarf":
      return {
        behind: null,
        front: (
          <>
            <path d="M26 34 C30 42 50 42 54 34 L56 42 C50 50 30 50 24 42 Z" {...solid} />
            <path d="M44 46 L48 74 L40 72 Z" {...solid} />
          </>
        ),
      };
    case "gloves":
      return {
        behind: null,
        front: (
          <>
            <path d="M2 68 L14 68 L16 76 C18 84 12 92 6 90 C0 88 0 78 2 68 Z" {...solid} />
            <path d="M78 68 L66 68 L64 76 C62 84 68 92 74 90 C80 88 80 78 78 68 Z" {...solid} />
            <path d="M2 68 L14 68 M66 68 L78 68" fill="none" stroke={ink} strokeOpacity={0.6} strokeWidth={1.6} />
          </>
        ),
      };
    case "guitar":
      return {
        behind: null,
        front: (
          <>
            <path d="M48 54 L64 34" fill="none" stroke={ink} strokeLinecap="round" strokeOpacity={0.85} strokeWidth={3} />
            <path d="M34 56 C22 52 18 68 30 76 C34 84 50 84 52 72 C62 66 56 50 46 54 Z" {...solid} />
            <circle cx={41} cy={68} fill={ink} fillOpacity={0.6} r={3.5} />
          </>
        ),
      };
    case "quiver":
      return {
        behind: (
          <>
            <path d="M54 30 L66 36 L58 78 L46 72 Z" {...solid} />
            <path d="M58 32 L64 20 M62 34 L70 24" fill="none" stroke={ink} strokeLinecap="round" strokeOpacity={0.85} strokeWidth={1.2} />
          </>
        ),
        front: inkedStroke("M26 40 L56 74", fill, 2.5),
      };
    case "tail":
      return {
        behind: null,
        front: <path d="M56 84 C72 80 76 64 66 54 C74 66 66 76 54 80 Z" {...solid} />,
      };
    default:
      return {
        behind: null,
        front: <circle cx={40} cy={56} r={6} {...solid} />,
      };
  }
}

function handPropOverlay(propId: string, fill: string, ink: string, shade: string): ReactNode {
  const solid = { fill, stroke: ink, strokeLinejoin: "round" as const, strokeOpacity: 0.75, strokeWidth: 1.2 };
  if (ROD_PROPS.has(propId)) {
    return (
      <>
        <rect height={78} rx={2.5} width={6} x={37} y={10} {...solid} />
        {propId === "sword" ? <rect fill={shade} height={4} rx={1} width={20} x={30} y={30} /> : null}
      </>
    );
  }
  if (VESSEL_PROPS.has(propId)) {
    return (
      <>
        <path d="M26 26 L54 26 L50 60 L30 60 Z" {...solid} />
        <path d="M54 32 C62 32 62 48 52 48" fill="none" stroke={ink} strokeOpacity={0.7} strokeWidth={1.4} />
        <rect fill={shade} height={4} width={28} x={26} y={26} />
      </>
    );
  }
  return <rect height={36} rx={3} width={28} x={26} y={24} {...solid} />;
}

export function PropArt({
  propId,
  category,
  color,
  selected,
}: {
  readonly propId: string;
  readonly category: "hand" | "head" | "body";
  readonly color: string;
  readonly selected: boolean;
}) {
  const fill = safeColor(color, RAISED);
  const ink = selected ? ACCENT : INK;
  const shade = darken(color, 0.3);
  if (category === "head") {
    return (
      <>
        {headSilhouette()}
        {headPropOverlay(propId, fill, ink, shade)}
      </>
    );
  }
  if (category === "body") {
    const overlay = bodyPropOverlay(propId, fill, ink, shade);
    return (
      <>
        {overlay.behind}
        {bustSilhouette()}
        {overlay.front}
      </>
    );
  }
  return (
    <>
      {handPropOverlay(propId, fill, ink, shade)}
      <path
        d="M22 62 C20 50 30 46 42 48 L54 52 C60 56 58 68 52 72 L30 76 C24 76 22 70 22 62 Z"
        fill={RAISED}
        stroke={INK}
        strokeLinejoin="round"
        strokeOpacity={0.7}
        strokeWidth={1.3}
      />
      <path d="M28 54 C22 56 22 64 28 66" fill="none" stroke={INK} strokeLinecap="round" strokeOpacity={0.6} strokeWidth={1} />
      <path d="M26 76 L28 92 L50 92 L52 74" fill={RAISED} stroke={INK} strokeOpacity={0.5} strokeWidth={1} />
    </>
  );
}
