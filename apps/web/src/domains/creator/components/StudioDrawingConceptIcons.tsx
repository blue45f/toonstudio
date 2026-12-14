import type { ReactElement, ReactNode } from "react";

export type BlendConceptCategory =
  | "normal"
  | "darken"
  | "lighten"
  | "contrast"
  | "component"
  | "extended";

export type PathBooleanOpKind = "union" | "subtract" | "intersect" | "exclude";
export type PathCornerJoinKind = "miter" | "round" | "bevel";
export type SymmetryVisualKind = "radial" | "kaleidoscope" | "spacing";
export type HalftoneTileKind = "circle" | "line" | "diamond" | "cross" | "star" | "invert";

interface ConceptSvgProps {
  readonly viewBox?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

function SvgIcon({ viewBox = "0 0 20 16", className = "size-4 shrink-0", children }: ConceptSvgProps): ReactElement {
  return (
    <svg viewBox={viewBox} fill="none" aria-hidden="true" className={className}>
      {children}
    </svg>
  );
}

const BLEND_COLORS: Readonly<Record<BlendConceptCategory, readonly [string, string, string]>> = {
  normal: ["var(--color-fg-3)", "var(--spectrum-pigment-3d, var(--color-cool))", "var(--spectrum-pigment-3d, var(--color-cool))"],
  darken: ["var(--color-fg-2)", "var(--color-fg-3)", "var(--color-fg)"],
  lighten: ["var(--color-fg-3)", "var(--spectrum-pigment-character, var(--color-warn))", "var(--spectrum-pigment-character, var(--color-warn))"],
  contrast: ["var(--color-fg-3)", "var(--spectrum-pigment-draw, var(--color-accent))", "var(--spectrum-pigment-character, var(--color-warn))"],
  component: ["var(--spectrum-pigment-collab, var(--color-cool))", "var(--spectrum-pigment-draw, var(--color-accent))", "var(--spectrum-pigment-market, var(--color-good))"],
  extended: ["var(--spectrum-pigment-3d, var(--color-cool))", "var(--spectrum-pigment-collab, var(--color-cool))", "var(--spectrum-pigment-draw, var(--color-accent))"],
};

/** 2개의 겹치는 원으로 합성 모드 성격을 직관적으로 보여주는 초소형 스와치. */
export function BlendModeOverlapIcon({
  category = "normal",
  className = "w-5 h-3.5 shrink-0",
}: {
  readonly category?: BlendConceptCategory;
  readonly className?: string;
}): ReactElement {
  const [base, top, overlap] = BLEND_COLORS[category];
  return (
    <SvgIcon viewBox="0 0 22 14" className={className}>
      <circle cx="8" cy="7" r="5" fill={base} fillOpacity="0.72" />
      <circle cx="14" cy="7" r="5" fill={top} fillOpacity="0.78" />
      <path d="M11 3.1a5 5 0 0 1 0 7.8a5 5 0 0 1 0-7.8Z" fill={overlap} />
      <circle cx="8" cy="7" r="5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.8" />
      <circle cx="14" cy="7" r="5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.8" />
    </SvgIcon>
  );
}

/** 클리핑: 아래 레이어 모양 안쪽에만 위 레이어가 얹혀 보이는 개념 아이콘. */
export function LayerClipMaskIcon({ className = "size-3.5 shrink-0" }: { readonly className?: string }): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      <rect x="2" y="9.5" width="14" height="4.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 9.5V5.5c0-.8.7-1.5 1.5-1.5H16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="7" y="2" width="7" height="4" rx="1" fill="var(--spectrum-pigment-collab, currentColor)" fillOpacity="0.45" stroke="currentColor" strokeWidth="1.2" />
    </SvgIcon>
  );
}

/** 알파 잠금: 이미 칠해진 도형 안쪽(투명 바깥 제외)만 칠해지는 개념 아이콘. */
export function LayerAlphaLockIcon({ className = "size-3.5 shrink-0" }: { readonly className?: string }): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      <rect x="2.5" y="2.5" width="15" height="11" rx="2" stroke="currentColor" strokeOpacity="0.4" strokeDasharray="2 1.5" strokeWidth="1.2" />
      <circle cx="10" cy="8" r="4" fill="var(--spectrum-pigment-character, currentColor)" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 8l1.4 1.4L12.3 6.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </SvgIcon>
  );
}

/** 참조 레이어: 채우기·명암 계산 시 기준 경계선으로 참조하는 개념 아이콘. */
export function LayerReferenceIcon({ className = "size-3.5 shrink-0" }: { readonly className?: string }): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      <rect x="3" y="2.5" width="14" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="10" cy="8" r="2.2" fill="var(--spectrum-pigment-draw, currentColor)" />
      <path d="M10 3.5v1.6M10 10.9v1.6M4.5 8h1.8M13.7 8h1.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </SvgIcon>
  );
}

/** 패스 불리언 4종 (합치기 · 빼기 · 교차만 · 겹침 뚫기). */
export function PathBooleanOpIcon({
  op,
  className = "size-4 shrink-0",
}: {
  readonly op: PathBooleanOpKind;
  readonly className?: string;
}): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      {op === "union" && (
        <path
          d="M3 4h7v2h4v7H7v-2H3V4Z"
          fill="var(--spectrum-pigment-3d, currentColor)"
          fillOpacity="0.36"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      )}
      {op === "subtract" && (
        <>
          <rect x="3" y="3" width="8.5" height="8" rx="1" fill="var(--spectrum-pigment-draw, currentColor)" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.3" />
          <rect x="8.5" y="5" width="8.5" height="8" rx="1" fill="var(--color-card)" stroke="currentColor" strokeDasharray="2 1.4" strokeWidth="1.2" />
        </>
      )}
      {op === "intersect" && (
        <>
          <rect x="3" y="3" width="8.5" height="8" rx="1" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
          <rect x="8.5" y="5" width="8.5" height="8" rx="1" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
          <rect x="8.5" y="5" width="3" height="6" fill="var(--spectrum-pigment-market, currentColor)" fillOpacity="0.52" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {op === "exclude" && (
        <>
          <rect x="3" y="3" width="8.5" height="8" rx="1" fill="var(--spectrum-pigment-character, currentColor)" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.2" />
          <rect x="8.5" y="5" width="8.5" height="8" rx="1" fill="var(--spectrum-pigment-character, currentColor)" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.2" />
          <rect x="8.5" y="5" width="3" height="6" fill="var(--color-card)" stroke="currentColor" strokeWidth="1" />
        </>
      )}
    </SvgIcon>
  );
}

/** 꺾임 모서리 3종 (각지게 · 둥글게 · 깎여서). */
export function PathCornerJoinIcon({
  join,
  className = "size-4 shrink-0",
}: {
  readonly join: PathCornerJoinKind;
  readonly className?: string;
}): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      {join === "miter" && <path d="M4 13V4h11" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="miter" strokeLinecap="square" />}
      {join === "round" && <path d="M4 13V4h11" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" />}
      {join === "bevel" && <path d="M4 13V4h11" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="bevel" strokeLinecap="butt" />}
    </SvgIcon>
  );
}

/** 교차 지우개: 겹쳐 지나간 선의 교차 끝부분만 끊어내는 아이콘. */
export function VectorIntersectionEraseIcon({ className = "size-4 shrink-0" }: { readonly className?: string }): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      <path d="M3 13L17 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4 3l4.2 3.8M11.8 9.2L16 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8.5 7l3 2" stroke="currentColor" strokeOpacity="0.45" strokeDasharray="1.5 1.5" strokeWidth="1.5" />
    </SvgIcon>
  );
}

/** 페더(가장자리 부드럽게): 선명한 직선 경계(좌) vs 부드러운 번짐 경계(우). */
export function SelectionFeatherEdgeIcon({ className = "w-7 h-4 shrink-0" }: { readonly className?: string }): ReactElement {
  return (
    <SvgIcon viewBox="0 0 32 16" className={className}>
      <rect x="2" y="3" width="10" height="10" rx="1" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="1.3" />
      <rect x="17.5" y="1.5" width="13" height="13" rx="3.5" fill="currentColor" fillOpacity="0.14" />
      <rect x="19" y="3" width="10" height="10" rx="2.5" fill="currentColor" fillOpacity="0.3" />
      <rect x="20.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" fillOpacity="0.55" />
    </SvgIcon>
  );
}

/** 대칭 모드 3종 (방사 · 만화경 · 간격 반사). */
export function SymmetryModeIcon({
  mode,
  className = "size-4 shrink-0",
}: {
  readonly mode: SymmetryVisualKind;
  readonly className?: string;
}): ReactElement {
  return (
    <SvgIcon viewBox="0 0 20 16" className={className}>
      {mode === "radial" && (
        <>
          <path d="M10 2v12M3.5 8h13M5.4 3.4l9.2 9.2M14.6 3.4l-9.2 9.2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.1" />
          <circle cx="10" cy="8" r="2" fill="currentColor" />
        </>
      )}
      {mode === "kaleidoscope" && (
        <>
          <polygon points="10,2 16,13 4,13" stroke="currentColor" strokeWidth="1.3" />
          <path d="M10 2v11M6.5 9.5l7-3M13.5 9.5l-7-3" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.1" />
        </>
      )}
      {mode === "spacing" && (
        <>
          <line x1="10" y1="2" x2="10" y2="14" stroke="currentColor" strokeDasharray="2 1.5" strokeWidth="1.2" />
          <path d="M6.5 5L3.5 8l3 3M13.5 5l3 3-3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </SvgIcon>
  );
}

/** 1점 · 2점 · 3점 투시 소실점 도해 아이콘. */
export function PerspectiveVanishingIcon({
  points,
  className = "w-6 h-4 shrink-0",
}: {
  readonly points: 1 | 2 | 3;
  readonly className?: string;
}): ReactElement {
  return (
    <SvgIcon viewBox="0 0 26 18" className={className}>
      <line x1="1" y1="7" x2="25" y2="7" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
      {points === 1 && (
        <>
          <circle cx="13" cy="7" r="1.5" fill="currentColor" />
          <path d="M13 7L3 16M13 7L23 16M13 7L5 2M13 7L21 2" stroke="currentColor" strokeWidth="1.1" />
        </>
      )}
      {points === 2 && (
        <>
          <circle cx="4" cy="7" r="1.4" fill="currentColor" />
          <circle cx="22" cy="7" r="1.4" fill="currentColor" />
          <path d="M4 7l9 6 9-6M4 7l9-4 9 4M13 3v10" stroke="currentColor" strokeWidth="1.1" />
        </>
      )}
      {points === 3 && (
        <>
          <circle cx="4" cy="7" r="1.3" fill="currentColor" />
          <circle cx="22" cy="7" r="1.3" fill="currentColor" />
          <circle cx="13" cy="16" r="1.3" fill="currentColor" />
          <path d="M4 7l9-4 9 4M4 7l9 9 9-9M13 3v13" stroke="currentColor" strokeWidth="1.1" />
        </>
      )}
    </SvgIcon>
  );
}

/** 타이포그래피 4종 아이콘 (자간 · 행간 · 기준선 · 루비/세로속가로). */
export function TypographyConceptIcon({
  kind,
  className = "w-5 h-3.5 shrink-0",
}: {
  readonly kind: "tracking" | "leading" | "baseline" | "ruby" | "tate-chu-yoko";
  readonly className?: string;
}): ReactElement {
  return (
    <SvgIcon viewBox="0 0 22 14" className={className}>
      {kind === "tracking" && (
        <>
          <path d="M3 10L5.5 3 8 10M4 8h3M14 10l2.5-7L19 10M15 8h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9.5 11.5h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {kind === "leading" && (
        <>
          <path d="M3 4h11M3 10h11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M17.5 3v8M16 4.5L17.5 3 19 4.5M16 9.5L17.5 11 19 9.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </>
      )}
      {kind === "baseline" && (
        <>
          <line x1="2" y1="11.5" x2="20" y2="11.5" stroke="currentColor" strokeDasharray="2 1.5" strokeWidth="1.1" />
          <path d="M4 11.5L6.5 4.5 9 11.5M5 9.2h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <rect x="13" y="3" width="5" height="5" rx="1" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="1.1" />
        </>
      )}
      {kind === "ruby" && (
        <>
          <circle cx="8" cy="3" r="1" fill="currentColor" />
          <circle cx="11" cy="3" r="1" fill="currentColor" />
          <circle cx="14" cy="3" r="1" fill="currentColor" />
          <rect x="6" y="6" width="10" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.3" />
        </>
      )}
      {kind === "tate-chu-yoko" && (
        <>
          <rect x="8.5" y="1" width="5" height="2.2" rx="0.6" fill="currentColor" fillOpacity="0.4" />
          <rect x="5" y="4.8" width="12" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
          <rect x="8.5" y="10.8" width="5" height="2.2" rx="0.6" fill="currentColor" fillOpacity="0.4" />
        </>
      )}
    </SvgIcon>
  );
}

/** 스크린톤 망점 타일 6종 (원형 · 선형 · 마름모 · 격자 · 별 · 반전). */
export function HalftonePatternTileIcon({
  kind,
  className = "size-4 shrink-0",
}: {
  readonly kind: HalftoneTileKind;
  readonly className?: string;
}): ReactElement {
  return (
    <SvgIcon viewBox="0 0 18 18" className={className}>
      <rect
        x="1"
        y="1"
        width="16"
        height="16"
        rx="2.5"
        fill={kind === "invert" ? "currentColor" : "none"}
        fillOpacity={kind === "invert" ? 0.8 : 0}
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      {kind === "circle" && (
        <>
          <circle cx="5.5" cy="5.5" r="1.8" fill="currentColor" />
          <circle cx="12.5" cy="5.5" r="1.8" fill="currentColor" />
          <circle cx="5.5" cy="12.5" r="1.8" fill="currentColor" />
          <circle cx="12.5" cy="12.5" r="1.8" fill="currentColor" />
        </>
      )}
      {kind === "line" && (
        <path d="M3 6l3-3M3 11l8-8M4 15L15 4M9 15l6-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      )}
      {kind === "diamond" && (
        <>
          <polygon points="5.5,3.5 7.5,5.5 5.5,7.5 3.5,5.5" fill="currentColor" />
          <polygon points="12.5,3.5 14.5,5.5 12.5,7.5 10.5,5.5" fill="currentColor" />
          <polygon points="5.5,10.5 7.5,12.5 5.5,14.5 3.5,12.5" fill="currentColor" />
          <polygon points="12.5,10.5 14.5,12.5 12.5,14.5 10.5,12.5" fill="currentColor" />
        </>
      )}
      {kind === "cross" && (
        <path d="M5.5 3v12M12.5 3v12M3 5.5h12M3 12.5h12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      )}
      {kind === "star" && (
        <>
          <path d="M5.5 3l.8 1.7L8 5.5l-1.7.8-.8 1.7-.8-1.7L3 5.5l1.7-.8Z" fill="currentColor" />
          <path d="M12.5 10l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8Z" fill="currentColor" />
        </>
      )}
      {kind === "invert" && (
        <>
          <circle cx="6" cy="6" r="2" fill="var(--color-card)" />
          <circle cx="12" cy="6" r="2" fill="var(--color-card)" />
          <circle cx="6" cy="12" r="2" fill="var(--color-card)" />
          <circle cx="12" cy="12" r="2" fill="var(--color-card)" />
        </>
      )}
    </SvgIcon>
  );
}
