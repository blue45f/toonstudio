/** 도해와 실제 미리보기의 선택·제목·좌우 표시는 카드와 정밀 편집에서 공유한다. */
import { useId } from "react";

import { CharacterHairRenderArt } from "./CharacterHairRenderArt";
import { ExpressionArt } from "./character-expression-preview";
import { BodyArt, GarmentArt, PropArt } from "./character-outfit-art";
import { EarsArt, EyesArt, FaceShapeArt, HairArt, HairOriginalArt, IrisesArt, MouthArt, NoseArt } from "./character-portrait-art";
import { ACCENT, ACCENT_SOFT, INK, LINE_STRONG, MUTED, PAPER, RAISED, clamp, n } from "./character-preview-palette";
import { characterHandGlyphLayout } from "./character-shaper-hand-glyph";
import { characterPoseGlyphJoints, resolveCharacterPoseGlyphDetail } from "./character-shaper-pose-glyph";

import type { CharacterHandPoseType, CharacterHandSide, CharacterSlotPreviewSpec } from "./character-shaper-contract";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

export interface CharacterSlotPreviewProps {
  readonly spec: CharacterSlotPreviewSpec;
  readonly handSide?: CharacterHandSide;
  /** Rendered width in CSS px; the height follows the 4:5 frame. CSS sizing (`h-full w-full`) wins. */
  readonly size?: number;
  readonly selected?: boolean;
  readonly className?: string;
  /** Accessible name; defaults to a Korean label derived from the spec kind. */
  readonly title?: string;
  /** 카드가 렌더를 구독한 경우 도해만 그려 가시성 감시와 렌더 요청을 중복하지 않는다. */
  readonly hairDiagramOnly?: boolean;
}

/* -------------------------------------------------------------------------- */
/* pose                                                                       */
/* -------------------------------------------------------------------------- */

function PoseArt({ presetId, selected }: { readonly presetId: string; readonly selected: boolean }) {
  const detail = resolveCharacterPoseGlyphDetail(presetId);
  const figure = detail.figure;
  const joints = characterPoseGlyphJoints(figure);
  const px = (point: readonly [number, number]) => `${n(point[0] * 100 - 10)} ${n(point[1] * 100 - 6)}`;
  const stroke = { fill: "none", stroke: INK, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 3.2 };
  const handRadius = (depth: number) => 2.3 + 1.4 * Math.max(0, depth);
  const marker = (point: readonly [number, number], r: number) => (
    <circle cx={point[0] * 100 - 10} cy={point[1] * 100 - 6} fill={INK} r={r} />
  );
  return (
    <>
      <path d="M16 84 L64 84" fill="none" stroke={selected ? ACCENT : LINE_STRONG} strokeDasharray="2 2.4" strokeLinecap="round" strokeWidth={1} />
      <path d={`M${px(joints.leftHip)} L${px(figure.leftKnee)} L${px(figure.leftFoot)}`} {...stroke} />
      <path d={`M${px(joints.rightHip)} L${px(figure.rightKnee)} L${px(figure.rightFoot)}`} {...stroke} />
      <path d={`M${px(figure.hips)} L${px(figure.neck)}`} {...stroke} strokeWidth={4.4} />
      <path d={`M${px(joints.rightShoulder)} L${px(joints.leftShoulder)}`} {...stroke} strokeWidth={3.6} />
      <path d={`M${px(joints.leftShoulder)} L${px(figure.leftElbow)} L${px(figure.leftHand)}`} {...stroke} />
      <path d={`M${px(joints.rightShoulder)} L${px(figure.rightElbow)} L${px(figure.rightHand)}`} {...stroke} />
      {marker(figure.leftHand, handRadius(detail.depth.leftHand))}
      {marker(figure.rightHand, handRadius(detail.depth.rightHand))}
      {marker(figure.leftFoot, 2.1)}
      {marker(figure.rightFoot, 2.1)}
      <circle
        cx={figure.head[0] * 100 - 10}
        cy={figure.head[1] * 100 - 6}
        fill={selected ? ACCENT : RAISED}
        r={6}
        stroke={INK}
        strokeWidth={2}
      />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* hand-pose                                                                  */
/* -------------------------------------------------------------------------- */

const FINGER_BASES: readonly { readonly x: number; readonly y: number; readonly length: number; readonly angle: number }[] = [
  { x: 30, y: 52, length: 19, angle: -9 },
  { x: 37, y: 50, length: 22, angle: -3 },
  { x: 44, y: 50, length: 20, angle: 3 },
  { x: 51, y: 52, length: 15, angle: 10 },
];

function fingerLine(x: number, y: number, length: number, angleDeg: number): { readonly d: string; readonly tip: readonly [number, number] } {
  const rad = (angleDeg * Math.PI) / 180;
  const tip: readonly [number, number] = [x + Math.sin(rad) * length, y - Math.cos(rad) * length];
  return { d: `M${n(x)} ${n(y)} L${n(tip[0])} ${n(tip[1])}`, tip };
}

function HandPoseArt({ poseType, selected }: { readonly poseType: CharacterHandPoseType; readonly selected: boolean }) {
  const layout = characterHandGlyphLayout(poseType);
  const [thumbCurl, ...fingerCurls] = layout.curls;
  const fan = 0.3 + 0.7 * layout.spread;
  const accent = selected ? ACCENT : INK;
  const fingers = FINGER_BASES.map((finger, index) => {
    const curl = clamp(fingerCurls[index] ?? 0, 0, 1);
    const line = fingerLine(finger.x, finger.y, finger.length * (1 - 0.72 * curl), finger.angle * fan);
    return { ...line, curl, key: index };
  });
  const thumb = fingerLine(28, 64, 17 * (1 - 0.3 * thumbCurl), layout.thumbAngle);
  const outlined = (d: string, key: string | number) => (
    <g key={key}>
      <path d={d} fill="none" stroke={INK} strokeLinecap="round" strokeWidth={6.4} />
      <path d={d} fill="none" stroke={RAISED} strokeLinecap="round" strokeWidth={4.2} />
    </g>
  );
  const prop = layout.prop;
  return (
    <>
      {prop === "rod" ? <rect fill={MUTED} height={64} rx={2.5} stroke={INK} strokeOpacity={0.5} width={6} x={37} y={26} /> : null}
      <path d="M27 52 Q26 74 32 78 L48 78 Q54 74 53 52 Q40 46 27 52 Z" fill={RAISED} stroke={INK} strokeLinejoin="round" strokeWidth={1.4} />
      <path d="M32 78 L30 92 L50 92 L48 78" fill={RAISED} stroke={INK} strokeLinejoin="round" strokeWidth={1.4} />
      {outlined(thumb.d, "thumb")}
      {fingers.map((finger) => outlined(finger.d, finger.key))}
      {fingers.map((finger) => (finger.curl >= 0.55 ? <circle key={`k${finger.key}`} cx={finger.tip[0]} cy={finger.tip[1]} fill={accent} fillOpacity={0.85} r={2.4} /> : null))}
      {prop === "phone" ? <rect fill={MUTED} height={24} rx={2.5} stroke={INK} strokeOpacity={0.6} width={13} x={33} y={38} /> : null}
      {prop === "pen" ? (
        <>
          <path d="M24 78 L54 38" fill="none" stroke={MUTED} strokeLinecap="round" strokeWidth={3} />
          <path d="M52 40 L58 32" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={2} />
        </>
      ) : null}
      {prop === "cup" ? (
        <>
          <rect fill={PAPER} height={20} rx={3} stroke={INK} strokeOpacity={0.6} width={20} x={30} y={40} />
          <path d="M50 46 C58 46 58 56 50 56" fill="none" stroke={INK} strokeOpacity={0.6} strokeWidth={1.4} />
        </>
      ) : null}
      {prop === "heart" ? (
        <path d="M33 46 C31 42 26 43 27 47 C27.5 50 31 52 33 54 C35 52 38.5 50 39 47 C40 43 35 42 33 46 Z" fill={ACCENT} stroke={INK} strokeOpacity={0.4} strokeWidth={0.8} />
      ) : null}
      {prop === "ring" ? <circle cx={31} cy={44} fill="none" r={4.2} stroke={accent} strokeWidth={1.6} /> : null}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* glyph fallback                                                             */
/* -------------------------------------------------------------------------- */

function GlyphArt({ caption, selected }: { readonly caption: string; readonly selected: boolean }) {
  const trimmed = caption.trim();
  const markY = trimmed ? 40 : 50;
  return (
    <>
      <rect fill={RAISED} height={28} rx={7} stroke={selected ? ACCENT : LINE_STRONG} strokeWidth={1.2} width={28} x={26} y={markY - 14} />
      <path
        d={`M40 ${n(markY - 10)} L43 ${n(markY - 3)} L50 ${n(markY)} L43 ${n(markY + 3)} L40 ${n(markY + 10)} L37 ${n(markY + 3)} L30 ${n(markY)} L37 ${n(markY - 3)} Z`}
        fill={INK}
        fillOpacity={0.75}
      />
      {trimmed ? (
        <text fill={MUTED} fontSize={7.5} fontWeight={600} textAnchor="middle" x={40} y={74}>
          {trimmed.length > 10 ? `${trimmed.slice(0, 9)}…` : trimmed}
        </text>
      ) : null}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Dispatcher                                                                 */
/* -------------------------------------------------------------------------- */

function defaultPreviewLabel(spec: CharacterSlotPreviewSpec): string {
  switch (spec.kind) {
    case "face-shape":
      return "얼굴형 미리보기";
    case "eyes":
      return "눈 미리보기";
    case "irises":
      return "눈동자 미리보기";
    case "nose":
      return "코 미리보기";
    case "mouth":
      return "입 미리보기";
    case "ears":
      return "귀 미리보기";
    case "hair":
      return "헤어 미리보기";
    case "hair-original":
      return "원본 헤어 미리보기";
    case "body":
      return `${Math.round(clamp(spec.headUnits, 2, 10))}두신 체형 미리보기`;
    case "garment":
      return "의상 미리보기";
    case "prop":
      return "액세서리 미리보기";
    case "expression":
      return "표정 미리보기";
    case "pose":
      return "포즈 미리보기";
    case "hand-pose":
      return `손 포즈 미리보기 (${spec.poseType})`;
    case "glyph":
    default:
      return spec.caption.trim() || "미리보기";
  }
}

/** `<title>` text: emoji live only here (never as the visual), pose tone rides along. */
function previewTitle(spec: CharacterSlotPreviewSpec, label: string): string | null {
  if (spec.kind === "expression") return spec.emoji ? `${label} ${spec.emoji}` : label;
  if (spec.kind === "pose") return spec.tone ? `${label} · ${spec.tone}` : label;
  if (spec.kind === "hand-pose") return `${label} · ${spec.poseType}`;
  return null;
}

function renderArt(spec: CharacterSlotPreviewSpec, selected: boolean, idBase: string, hairDiagramOnly: boolean): ReactNode {
  switch (spec.kind) {
    case "face-shape":
      return <FaceShapeArt face={spec.face} idBase={idBase} selected={selected} />;
    case "eyes":
      return <EyesArt idBase={idBase} lid={spec.lid} selected={selected} size={spec.size} spacing={spec.spacing} tilt={spec.tilt} />;
    case "irises":
      return <IrisesArt color={spec.color} highlight={spec.highlight} idBase={idBase} irisSize={spec.irisSize} pupil={spec.pupil} selected={selected} />;
    case "nose":
      return <NoseArt glyph={spec.glyph} height={spec.height} selected={selected} width={spec.width} />;
    case "mouth":
      return <MouthArt fullness={spec.fullness} open={spec.open} selected={selected} smile={spec.smile} width={spec.width} />;
    case "ears":
      return <EarsArt glyph={spec.glyph} selected={selected} size={spec.size} />;
    case "hair": {
      const diagram = (
        <HairArt bangStyle={spec.bangStyle} baseColor={spec.baseColor} idBase={idBase} length={spec.length}
          selected={selected} style={spec.style} tipColor={spec.tipColor} volume={spec.volume} />
      );
      return hairDiagramOnly ? diagram : <CharacterHairRenderArt spec={spec} selected={selected}>{diagram}</CharacterHairRenderArt>;
    }
    case "hair-original":
      return <HairOriginalArt selected={selected} />;
    case "body":
      return (
        <BodyArt
          headUnits={spec.headUnits}
          legLength={spec.legLength}
          selected={selected}
          shoulderWidth={spec.shoulderWidth}
          torsoLength={spec.torsoLength}
        />
      );
    case "garment":
      return <GarmentArt glyph={spec.glyph} color={spec.color} selected={selected} />;
    case "prop":
      return <PropArt category={spec.category} color={spec.color} propId={spec.propId} selected={selected} />;
    case "expression":
      return <ExpressionArt idBase={idBase} selected={selected} weights={spec.weights} />;
    case "pose":
      return <PoseArt presetId={spec.presetId} selected={selected} />;
    case "hand-pose":
      return <HandPoseArt poseType={spec.poseType} selected={selected} />;
    case "glyph":
    default:
      return <GlyphArt caption={spec.caption} selected={selected} />;
  }
}

/**
 * Deterministic 4:5 preview for one slot card. The frame fills with the panel token and tints
 * with the accent when selected; the artwork itself never depends on time, randomness or assets.
 */
export function CharacterSlotPreview({ spec, handSide, size = 80, selected = false, className, title, hairDiagramOnly = false }: CharacterSlotPreviewProps) {
  const idBase = `csp-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const label = title ?? defaultPreviewLabel(spec);
  const svgTitle = previewTitle(spec, label);
  const width = clamp(size, 8, 2048);
  return (
    <svg
      aria-label={label}
      className={cn("block shrink-0 select-none overflow-hidden", className)}
      data-character-preview={spec.kind}
      data-character-preview-hand-pose={spec.kind === "hand-pose" ? spec.poseType : undefined}
      data-character-preview-selected={selected ? "true" : undefined}
      focusable="false"
      height={width * 1.25}
      role="img"
      viewBox="0 0 80 100"
      width={width}
    >
      {svgTitle ? <title>{svgTitle}</title> : null}
      <rect fill={PAPER} height={100} width={80} />
      {selected ? <rect fill={ACCENT_SOFT} height={100} width={80} /> : null}
      {spec.kind === "hand-pose" && handSide === "right"
        ? <g transform="translate(80 0) scale(-1 1)">{renderArt(spec, selected, idBase, hairDiagramOnly)}</g>
        : renderArt(spec, selected, idBase, hairDiagramOnly)}
    </svg>
  );
}
