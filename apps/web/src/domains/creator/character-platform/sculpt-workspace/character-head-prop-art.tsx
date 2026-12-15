import { getStudioVrmHairClip } from "../../vrm/studio-vrm-hair-clips";
import type { ReactNode } from "react";

const INK = "currentColor";
const PAPER = "var(--color-panel)";

/** Colour stroke over a currentColor hairline, so dark spec colours stay visible on dark chrome. */
export function inkedStroke(d: string, color: string, width: number, key?: string): ReactNode {
  return (
    <g key={key}>
      <path d={d} fill="none" stroke={INK} strokeLinecap="round" strokeOpacity={0.55} strokeWidth={width + 1.4} />
      <path d={d} fill="none" stroke={color} strokeLinecap="round" strokeWidth={width} />
    </g>
  );
}

export function headPropOverlay(propId: string, fill: string, ink: string, shade: string): ReactNode {
  const solid = { fill, stroke: ink, strokeLinejoin: "round" as const, strokeOpacity: 0.75, strokeWidth: 1.2 };
  const clip = getStudioVrmHairClip(propId);
  if (clip) return <image height={15} href={clip.thumbnailUrl} transform="rotate(-10 53 33)" width={20} x={43} y={26} />;
  switch (propId) {
    case "cap":
      return (
        <>
          <path d="M22 46 C22 30 30 24 40 24 C50 24 58 30 58 46 Z" {...solid} />
          <path d="M18 46 Q40 38 62 46 Q40 52 18 46 Z" fill={shade} stroke={ink} strokeOpacity={0.75} strokeWidth={1.1} />
        </>
      );
    case "beret":
      return (
        <>
          <path d="M20 40 C16 26 34 20 48 24 C60 27 64 36 58 42 Q40 36 20 40 Z" {...solid} />
          <circle cx={44} cy={22} fill={shade} r={1.8} />
        </>
      );
    case "beanie":
      return (
        <>
          <path d="M22 48 C22 26 30 18 40 18 C50 18 58 26 58 48 Z" {...solid} />
          <rect fill={shade} height={8} rx={2} stroke={ink} strokeOpacity={0.75} strokeWidth={1} width={36} x={22} y={42} />
          <circle cx={40} cy={16} fill={fill} r={3.5} stroke={ink} strokeOpacity={0.75} strokeWidth={1} />
        </>
      );
    case "surgicalCap":
      return (
        <>
          <path d="M21 44 C22 26 32 22 40 22 C48 22 58 26 59 44 Z" {...solid} />
          <rect fill={shade} height={4} width={38} x={21} y={44} />
          <path d="M56 48 L62 56 M58 48 L60 58" fill="none" stroke={ink} strokeLinecap="round" strokeOpacity={0.8} strokeWidth={1.2} />
        </>
      );
    case "glasses":
      return (
        <>
          <g fill={PAPER} fillOpacity={0.35} stroke={INK} strokeOpacity={0.55} strokeWidth={3.2}>
            <rect height={10} rx={3} width={14} x={24} y={49} />
            <rect height={10} rx={3} width={14} x={42} y={49} />
          </g>
          <g fill="none" stroke={fill} strokeWidth={1.8}>
            <rect height={10} rx={3} width={14} x={24} y={49} />
            <rect height={10} rx={3} width={14} x={42} y={49} />
          </g>
          {inkedStroke("M38 53 L42 53 M24 52 L19 50 M56 52 L61 50", fill, 1.8)}
        </>
      );
    case "sunglasses":
      return (
        <g stroke={ink} strokeLinecap="round" strokeOpacity={0.75} strokeWidth={1}>
          <rect fill={fill} height={10} rx={3} width={14} x={24} y={49} />
          <rect fill={fill} height={10} rx={3} width={14} x={42} y={49} />
          <path d="M38 52 L42 52 M24 52 L19 50 M56 52 L61 50" fill="none" />
        </g>
      );
    case "goggles":
      return (
        <g stroke={ink} strokeOpacity={0.75} strokeWidth={1.1}>
          <path d="M26 40 C18 42 18 48 24 50 M54 40 C62 42 62 48 56 50" fill="none" stroke={shade} strokeWidth={2.2} />
          <circle cx={32} cy={40} fill={fill} fillOpacity={0.8} r={6} />
          <circle cx={48} cy={40} fill={fill} fillOpacity={0.8} r={6} />
          <path d="M38 40 L42 40" fill="none" />
        </g>
      );
    case "eyepatch":
      return (
        <>
          <path d="M43 50 L24 38 M51 50 L57 44" fill="none" stroke={ink} strokeLinecap="round" strokeOpacity={0.85} strokeWidth={1.3} />
          <circle cx={47} cy={54} fill={fill} r={6} stroke={ink} strokeOpacity={0.75} strokeWidth={1} />
        </>
      );
    case "headphones":
      return (
        <>
          {inkedStroke("M22 50 C22 24 58 24 58 50", fill, 3.2)}
          <rect fill={fill} height={12} rx={3} stroke={ink} strokeOpacity={0.75} strokeWidth={1} width={7} x={18} y={46} />
          <rect fill={fill} height={12} rx={3} stroke={ink} strokeOpacity={0.75} strokeWidth={1} width={7} x={55} y={46} />
        </>
      );
    case "earmuffs":
      return (
        <>
          {inkedStroke("M24 50 C26 30 54 30 56 50", fill, 2)}
          <circle cx={23} cy={54} fill={fill} r={5} stroke={ink} strokeOpacity={0.75} strokeWidth={1} />
          <circle cx={57} cy={54} fill={fill} r={5} stroke={ink} strokeOpacity={0.75} strokeWidth={1} />
        </>
      );
    case "catEars":
      return (
        <>
          <path d="M25 41 L27 17 L40 33 Z" {...solid} />
          <path d="M55 41 L53 17 L40 33 Z" {...solid} />
          <path d="M28 37 L29 24 L36 32 Z M52 37 L51 24 L44 32 Z" fill={shade} />
        </>
      );
    case "elfEars":
      return (
        <>
          <path d="M24 46 L8 34 L22 58 Z" {...solid} />
          <path d="M56 46 L72 34 L58 58 Z" {...solid} />
          <path d="M22 48 L12 38 M58 48 L68 38" fill="none" stroke={ink} strokeOpacity={0.5} strokeWidth={0.9} />
        </>
      );
    case "horns":
      return (
        <>
          <path d="M28 34 C22 26 22 16 28 12 C28 20 30 26 34 32 Z" {...solid} />
          <path d="M52 34 C58 26 58 16 52 12 C52 20 50 26 46 32 Z" {...solid} />
        </>
      );
    case "halo":
      return (
        <>
          <ellipse cx={40} cy={22} fill="none" rx={16} ry={4.5} stroke={fill} strokeWidth={3} />
          <ellipse cx={40} cy={22} fill="none" rx={16} ry={4.5} stroke={ink} strokeOpacity={0.4} strokeWidth={0.8} />
        </>
      );
    case "crown":
      return (
        <>
          <path d="M22 42 L22 22 L31 32 L40 16 L49 32 L58 22 L58 42 Z" {...solid} />
          <g fill={PAPER}>
            <circle cx={31} cy={38} r={1.6} />
            <circle cx={40} cy={36} r={1.6} />
            <circle cx={49} cy={38} r={1.6} />
          </g>
        </>
      );
    case "flowerCrown":
      return (
        <>
          {inkedStroke("M22 42 C28 30 52 30 58 42", shade, 3)}
          <g fill={fill} stroke={ink} strokeOpacity={0.6} strokeWidth={0.8}>
            {[[26, 36], [33, 31], [40, 29], [47, 31], [54, 36]].map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r={3} />
            ))}
          </g>
          <g fill={PAPER}>
            {[[26, 36], [33, 31], [40, 29], [47, 31], [54, 36]].map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r={1} />
            ))}
          </g>
        </>
      );
    case "ribbon":
      return (
        <>
          <path d="M54 28 C46 18 44 30 54 28 Z" {...solid} />
          <path d="M54 28 C62 18 64 30 54 28 Z" {...solid} />
          {inkedStroke("M52 30 L49 38 M56 30 L59 38", fill, 2)}
          <circle cx={54} cy={28} fill={shade} r={2.2} />
        </>
      );
    case "hairpin":
      return inkedStroke("M26 34 L38 30 M27 37 L39 33", fill, 2.5);
    case "headband":
      return inkedStroke("M23 44 C30 38 50 38 57 44", fill, 3.5);
    case "gat":
      return (
        <>
          <ellipse cx={40} cy={36} fill={shade} rx={30} ry={5} stroke={ink} strokeOpacity={0.75} strokeWidth={1.1} />
          <path d="M31 36 L32 16 Q40 13 48 16 L49 36 Q40 38 31 36 Z" {...solid} />
          {inkedStroke("M24 40 Q26 62 35 74 M56 40 Q54 62 45 74", shade, 1)}
        </>
      );
    case "binyeo":
      // 쪽머리 뒤에 가로로 꽂혀 양옆으로 나온 핀 끝과 한쪽 꽃 장식.
      return (
        <>
          {inkedStroke("M12 58 L23 56.5", fill, 2.2)}
          {inkedStroke("M57 56.5 L65 55", fill, 2.2)}
          <circle cx={68} cy={54.5} r={3.6} {...solid} />
          <circle cx={68} cy={54.5} fill={PAPER} r={1.2} />
        </>
      );
    case "tiara":
      return (
        <>
          <path d="M25 40 Q40 32 55 40 L52 35 L47 34 L44 29 L40 24 L36 29 L33 34 L28 35 Z" {...solid} />
          <circle cx={40} cy={31} fill={PAPER} r={1.8} stroke={ink} strokeOpacity={0.6} strokeWidth={0.8} />
        </>
      );
    case "strawHat":
      return (
        <>
          <ellipse cx={40} cy={38} rx={31} ry={6} {...solid} />
          <path d="M26 38 C26 24 32 19 40 19 C48 19 54 24 54 38 Z" {...solid} />
          <path d="M26.5 34 Q40 37 53.5 34 L54 38 Q40 41 26 38 Z" fill={shade} />
        </>
      );
    case "gradCap":
      return (
        <>
          <path d="M28 36 L28 44 Q40 49 52 44 L52 36 Z" fill={shade} stroke={ink} strokeOpacity={0.75} strokeWidth={1.1} />
          <path d="M12 32 L40 22 L68 32 L40 42 Z" {...solid} />
          {inkedStroke("M40 32 L62 34 L62 46", shade, 1.2)}
          <rect fill={shade} height={6} rx={1} width={3} x={60.5} y={46} />
        </>
      );
    case "bunnyEars":
      return (
        <>
          <path d="M31 35 C25 22 25 6 30 4 C35 6 37 22 35 35 Z" {...solid} />
          <path d="M49 35 C55 22 55 6 50 4 C45 6 43 22 45 35 Z" {...solid} />
          <path d="M31 30 C28 21 28 11 30 9 C33 11 34 21 33 30 Z M49 30 C52 21 52 11 50 9 C47 11 46 21 47 30 Z" fill={shade} />
          {inkedStroke("M23 44 C28 34 52 34 57 44", fill, 2.5)}
        </>
      );
    case "faceMask":
      return (
        <>
          <path d="M25 52 C24 66 56 66 55 52 Q40 56 25 52 Z" {...solid} />
          <path d="M25 54 L20 50 M55 54 L60 50" fill="none" stroke={ink} strokeLinecap="round" strokeOpacity={0.8} strokeWidth={1.2} />
        </>
      );
    case "choker":
      return (
        <>
          <rect fill={fill} height={4} rx={2} stroke={ink} strokeOpacity={0.75} strokeWidth={1} width={16} x={32} y={70} />
          <circle cx={40} cy={75.5} fill={PAPER} r={1.6} stroke={ink} strokeOpacity={0.6} strokeWidth={0.8} />
        </>
      );
    default:
      return inkedStroke("M24 40 Q40 34 56 40", fill, 3);
  }
}
