/**
 * 구인 광장 캐릭터 보기의 고밀도 전신 웹툰 크리에이터 아바타 SVG 렌더러.
 * 발밑 고리는 사람 도장(PlazaPersonGlyph)과 같은 상태 모양을 쓴다: 지금 가능 = 사각 표지, 일정 맞춰 = 고리만, 마감 중 = 이중 고리 + 흐린 몸.
 * 색은 테마 의미 토큰(`var(--color-*)`)만 쓰며, 직군별 헤어·의상·소품·보행 발걸음·감정 표현을 한 장의 SVG로 그린다.
 */

import { memo } from "react";

import "../plaza-stage-motion.css";

import type {
  Freshness,
  PlazaAvatarArchetypeId,
  PlazaAvailability,
  PlazaEmoteId,
  PlazaFacing,
} from "../plaza-types";

import { getArchetypeSpec } from "./plaza-avatar-catalog";
import { PLAZA_CAST_IDLE_URL, PLAZA_CAST_WORK_URL } from "./plaza-cast-sprites";

export interface PlazaAvatarFigureProps {
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly availability?: PlazaAvailability | null;
  readonly freshness?: Freshness;
  readonly facing?: PlazaFacing;
  readonly moving?: boolean;
  readonly pose?: "idle" | "work";
  readonly emoteId?: PlazaEmoteId | null;
  readonly kind?: "person" | "example" | "me";
  readonly size?: number;
}

function EmoteBadgeSvg({ emoteId }: { readonly emoteId: PlazaEmoteId }) {
  switch (emoteId) {
    case "sparkle-focus":
      return (
        <g data-plaza-emote="sparkle-focus">
          <circle cx={49} cy={13} r={8.5} strokeWidth={1.2} style={{ fill: "var(--color-card)", stroke: "var(--color-accent)" }} />
          <path d="M 49 6.5 L 51 11 L 55.5 13 L 51 15 L 49 19.5 L 47 15 L 42.5 13 L 47 11 Z" style={{ fill: "var(--color-accent)" }} />
          <circle cx={15} cy={14} r={2.4} style={{ fill: "var(--color-warn)" }} />
        </g>
      );
    case "ink-slash":
      return (
        <g data-plaza-emote="ink-slash">
          <path d="M 9 24 Q 32 3 55 18" strokeWidth={2.8} strokeLinecap="round" style={{ fill: "none", stroke: "var(--color-cool)" }} />
          <path d="M 14 14 Q 34 2 53 10" strokeWidth={1.6} strokeLinecap="round" style={{ fill: "none", stroke: "var(--color-accent)" }} />
        </g>
      );
    case "coffee-cheers":
      return (
        <g data-plaza-emote="coffee-cheers">
          <circle cx={49} cy={13} r={8.5} strokeWidth={1.2} style={{ fill: "var(--color-card)", stroke: "var(--color-warn)" }} />
          <rect x={44.5} y={9.5} width={8.5} height={8.5} rx={2} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)", strokeWidth: 1 }} />
          <path d="M 53 11.5 C 55.5 11.5 55.5 15.5 53 15.5" style={{ fill: "none", stroke: "var(--color-fg)", strokeWidth: 1.1 }} />
          <path d="M 47 7 Q 48 4.5 49 7 M 50.5 7 Q 51.5 4.5 52.5 7" style={{ fill: "none", stroke: "var(--color-fg-2)", strokeWidth: 1 }} />
        </g>
      );
    case "heart-synergy":
      return (
        <g data-plaza-emote="heart-synergy">
          <circle cx={49} cy={13} r={8.5} strokeWidth={1.2} style={{ fill: "var(--color-card)", stroke: "var(--color-accent)" }} />
          <path
            d="M 49 18 C 49 18 43 13.5 43 10.5 C 43 8.8 44.6 7.5 46.3 7.5 C 47.6 7.5 48.5 8.3 49 9.2 C 49.5 8.3 50.4 7.5 51.7 7.5 C 53.4 7.5 55 8.8 55 10.5 C 55 13.5 49 18 49 18 Z"
            style={{ fill: "var(--color-accent)" }}
          />
        </g>
      );
    case "victory-jump":
      return (
        <g data-plaza-emote="victory-jump">
          <circle cx={49} cy={12} r={8.5} strokeWidth={1.2} style={{ fill: "var(--color-card)", stroke: "var(--color-good)" }} />
          <polygon points="49,5.5 50.8,9.8 55.2,9.8 51.7,12.5 53,16.8 49,14.2 45,16.8 46.3,12.5 42.8,9.8 47.2,9.8" style={{ fill: "var(--color-good)" }} />
          <circle cx={14} cy={12} r={2.2} style={{ fill: "var(--color-accent)" }} />
        </g>
      );
    case "pd-stamp":
      return (
        <g data-plaza-emote="pd-stamp">
          <circle cx={49} cy={12} r={8} strokeWidth={1.8} style={{ fill: "var(--color-card)", stroke: "var(--color-good)" }} />
          <path d="M 45 12 L 47.8 14.8 L 53 9.2" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ fill: "none", stroke: "var(--color-good)" }} />
        </g>
      );
    default:
      return null;
  }
}

/** 직군별 헤어 실루엣(앞머리 + 뒤쪽 볼륨). */
function HairSilhouette({
  archetypeId,
  hairFill,
  coatFill,
  accentFill,
}: {
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly hairFill: string;
  readonly coatFill: string;
  readonly accentFill: string;
}) {
  if (archetypeId === "cat-mascot") {
    return (
      <g>
        <polygon points="-8,-4 -5,-12.5 -1,-6.5" strokeWidth={1} strokeLinejoin="round" style={{ fill: hairFill, stroke: "var(--color-fg)" }} />
        <polygon points="8,-4 5,-12.5 1,-6.5" strokeWidth={1} strokeLinejoin="round" style={{ fill: hairFill, stroke: "var(--color-fg)" }} />
        <polygon points="-6.6,-5.2 -5,-10 -2.6,-6.8" style={{ fill: "var(--color-card)", opacity: 0.75 }} />
        <polygon points="6.6,-5.2 5,-10 2.6,-6.8" style={{ fill: "var(--color-card)", opacity: 0.75 }} />
      </g>
    );
  }
  if (archetypeId === "line-artist") {
    // 포니테일 묶음머리 + 가벼운 앞머리
    return (
      <g>
        <path d="M -8 -2 Q -13 4 -10 10 Q -7 7 -7 2 Z" strokeWidth={0.9} style={{ fill: hairFill, stroke: "var(--color-fg)" }} />
        <circle cx={-8.5} cy={-1.5} r={2} style={{ fill: accentFill }} />
      </g>
    );
  }
  if (archetypeId === "colorist") {
    // 아티스트 베레모
    return (
      <g>
        <ellipse cx={-1} cy={-9.2} rx={9.2} ry={3.8} transform="rotate(-11)" strokeWidth={1.05} style={{ fill: coatFill, stroke: "var(--color-fg)" }} />
        <line x1={-1.5} y1={-12.5} x2={-0.5} y2={-14.2} strokeWidth={1.3} strokeLinecap="round" style={{ stroke: "var(--color-fg)" }} />
      </g>
    );
  }
  if (archetypeId === "action-mocap") {
    // 창작자 헤어밴드
    return (
      <path d="M -8.6 -3.5 Q 0 -7.2 8.6 -3.5" fill="none" strokeWidth={2.2} strokeLinecap="round" style={{ stroke: accentFill }} />
    );
  }
  return null;
}

/** 바닥 고리 둘레(타원 rx19·ry5.5)의 300°를 그리고 60°를 비운다(10–30분 전 소식). */
const RECENT_RING_DASH = "69 14";

export const PlazaAvatarFigure = memo(function PlazaAvatarFigure({
  archetypeId,
  availability = null,
  freshness = "fresh",
  facing = "down",
  moving = false,
  pose = "idle",
  emoteId = null,
  kind = "person",
  size = 48,
}: PlazaAvatarFigureProps) {
  const spec = getArchetypeSpec(archetypeId);
  const flipX = facing === "left" ? -1 : 1;
  const isBack = facing === "up";
  const isSide = facing === "left" || facing === "right";
  const walkingNorth = moving && isBack;
  const strideLift = moving ? -2.4 : 0;
  const isMe = kind === "me";
  const isExample = kind === "example";
  const recent = freshness === "recent" && kind === "person";
  const deadline = !isMe && availability === "on-deadline";
  const now = !isMe && availability === "now";
  // 상태는 색이 아니라 표지 유무로 가른다(L9): 고리는 셋 다 1.5px, 지금 가능 = 사각 표지, 마감 중 = 이중 고리 + 흐린 몸.
  const ringStroke = isMe ? "var(--color-accent)" : isExample ? "var(--color-fg-3)" : "var(--color-line-strong)";
  const ringDash = isExample ? "3 2.5" : recent ? RECENT_RING_DASH : undefined;
  const figureState = isMe ? "me" : (availability ?? "unknown");
  const spriteUrl = pose === "work" ? PLAZA_CAST_WORK_URL[archetypeId] : PLAZA_CAST_IDLE_URL[archetypeId];
  const spriteTransform =
    [flipX < 0 ? "scaleX(-1)" : "", walkingNorth ? "scale(0.95) translateY(-3px)" : moving ? "translateY(-2px)" : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const baseShadowFilter = isMe
    ? "drop-shadow(0 2px 3px color-mix(in oklch, var(--color-fg) 30%, transparent))"
    : "drop-shadow(0 1px 2px color-mix(in oklch, var(--color-fg) 22%, transparent))";
  const spriteFilter = walkingNorth ? `${baseShadowFilter} brightness(0.94)` : baseShadowFilter;
  const spriteOpacity = (deadline ? 0.62 : 1) * (recent ? 0.7 : 1);
  const fallbackFigureOpacity = (deadline ? 0.5 : 1) * (recent ? 0.7 : 1);

  return (
    <span
      aria-hidden="true"
      data-plaza-avatar-figure={archetypeId}
      data-plaza-avatar-kind={kind}
      data-plaza-figure-state={figureState}
      data-plaza-freshness={freshness}
      data-facing={facing}
      data-moving={moving ? "true" : undefined}
      className="pointer-events-none relative inline-flex shrink-0 items-center justify-center select-none"
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      {/* 바닥 접지·L9 상태 고리·고대비 폴백 SVG */}
      <svg width={size} height={size} viewBox="0 0 64 64" focusable="false" className="absolute inset-0">
        {/* 발밑 부드러운 접지 그림자 */}
        <ellipse cx={32} cy={55.5} rx={16} ry={4.2} style={{ fill: "var(--color-fg)", opacity: isMe ? 0.2 : 0.14 }} />

        {/* 발밑 고리: L9 상태 모양 계약 유지 */}
        <ellipse
          data-plaza-figure-ring="outer"
          cx={32}
          cy={56}
          rx={19}
          ry={5.5}
          strokeWidth={1.5}
          strokeDasharray={ringDash}
          style={{ fill: isMe ? "var(--color-accent-soft)" : "none", stroke: ringStroke }}
        />
        {deadline ? (
          <ellipse data-plaza-figure-ring="inner" cx={32} cy={56} rx={15} ry={3.6} strokeWidth={1.5} strokeDasharray={isExample ? "3 2.5" : undefined} style={{ fill: "none", stroke: ringStroke }} />
        ) : null}
        {now ? (
          <rect data-plaza-figure-marker="now" x={47} y={46} width={6} height={6} rx={1} style={{ fill: "var(--color-good)", stroke: "var(--color-canvas)", strokeWidth: 1 }} />
        ) : null}

        {/* 보행 발걸음 파동 및 먼지 */}
        {moving ? (
          <g data-plaza-dust="true" opacity={0.72}>
            <ellipse cx={32} cy={56} rx={23} ry={7} fill="none" strokeWidth={1} strokeDasharray="4 3" style={{ stroke: isMe ? "var(--color-accent)" : "var(--color-line-strong)" }} />
            <circle cx={19} cy={55} r={2.6} style={{ fill: "var(--color-line-strong)" }} />
            <circle cx={45} cy={56} r={2.2} style={{ fill: "var(--color-line-strong)" }} />
            {walkingNorth ? (
              <g data-plaza-north-stride="true">
                <path
                  d="M 27.5 60.5 L 32 57 L 36.5 60.5"
                  fill="none"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ stroke: isMe ? "var(--color-accent)" : "var(--color-line-strong)" }}
                />
                <circle cx={32} cy={62.5} r={1.6} style={{ fill: "var(--color-line-strong)" }} />
              </g>
            ) : null}
          </g>
        ) : null}

        <g className="hidden [forced-colors:inline]" opacity={fallbackFigureOpacity}>
          {/* 전신 웹툰 크리에이터 아바타 */}
          <g transform={`translate(32, ${32 + strideLift}) scale(${flipX}, 1)`}>
            {/* 코트·작업복 뒷자락 */}
            <path
              d="M -9.5 -2 Q -14.5 11 -11.5 20.5 L 11.5 20.5 Q 14.5 11 9.5 -2 Z"
              strokeWidth={1.2}
              strokeLinejoin="round"
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)", opacity: 0.94 }}
            />

            {/* 양다리 + 스튜디오 스니커즈 */}
            <g transform={moving ? "rotate(-15 -4 11)" : undefined}>
              <rect x={-6.4} y={11} width={4.8} height={9.5} rx={2.2} style={{ fill: "var(--color-fg)", stroke: "var(--color-canvas)", strokeWidth: 0.65 }} />
              <ellipse cx={-3.6} cy={21} rx={3.3} ry={1.7} style={{ fill: "var(--color-card)", stroke: "var(--color-fg)", strokeWidth: 0.9 }} />
            </g>
            <g transform={moving ? "rotate(15 4 11)" : undefined}>
              <rect x={1.6} y={11} width={4.8} height={9.5} rx={2.2} style={{ fill: "var(--color-fg)", stroke: "var(--color-canvas)", strokeWidth: 0.65 }} />
              <ellipse cx={4.4} cy={21} rx={3.3} ry={1.7} style={{ fill: "var(--color-card)", stroke: "var(--color-fg)", strokeWidth: 0.9 }} />
            </g>

            {/* 상의 재킷 · 레이어드 칼라 · 스튜디오 앞치마/포켓 */}
            <path
              d="M -8.8 -3 L 8.8 -3 L 7.6 13 L -7.6 13 Z"
              strokeWidth={1.25}
              strokeLinejoin="round"
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)" }}
            />
            <path d="M -4.2 -3 L 0 2.5 L 4.2 -3 Z" style={{ fill: "var(--color-card)", stroke: "var(--color-fg)", strokeWidth: 0.85 }} />
            <path d="M -2.6 -1.5 L 2.6 -1.5 L 1.6 5.2 L -1.6 5.2 Z" style={{ fill: spec.accentFill }} />
            {/* 주머니 펜 클립 디테일 */}
            <rect x={2.4} y={6.2} width={3.6} height={3.8} rx={0.8} style={{ fill: "var(--color-card)", opacity: 0.85, stroke: "var(--color-fg)", strokeWidth: 0.7 }} />

            {/* 양팔 */}
            <rect
              x={-11.8}
              y={-2}
              width={4}
              height={11}
              rx={2}
              transform={moving ? "rotate(20 -10 -2)" : "rotate(9 -10 -2)"}
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)", strokeWidth: 1 }}
            />
            <rect
              x={7.8}
              y={-2}
              width={4}
              height={11}
              rx={2}
              transform={emoteId ? "rotate(-48 9 -2)" : moving ? "rotate(-20 9 -2)" : "rotate(-10 9 -2)"}
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)", strokeWidth: 1 }}
            />

            {/* 직군별 시그니처 창작 소품 */}
            {spec.propKind === "stylus" ? (
              <g>
                <line x1={10.5} y1={7.5} x2={18.5} y2={-4.5} strokeWidth={2.2} strokeLinecap="round" style={{ stroke: spec.accentFill }} />
                <circle cx={18.5} cy={-4.5} r={1.3} style={{ fill: "var(--color-fg)" }} />
              </g>
            ) : null}
            {spec.propKind === "espresso" ? (
              <g>
                <rect x={10.5} y={3.5} width={6} height={6.5} rx={1.3} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)", strokeWidth: 0.95 }} />
                <path d="M 12.5 2 Q 13.5 -0.2 14.5 2" fill="none" strokeWidth={0.9} style={{ stroke: "var(--color-fg-2)" }} />
              </g>
            ) : null}
            {spec.propKind === "beret" ? (
              <g>
                <ellipse cx={13} cy={7.2} rx={5.2} ry={3.4} style={{ fill: "var(--color-card)", stroke: "var(--color-fg)", strokeWidth: 0.95 }} />
                <circle cx={11} cy={6.8} r={1} style={{ fill: "var(--color-accent)" }} />
                <circle cx={13.5} cy={6.2} r={1} style={{ fill: "var(--color-pigment-3d)" }} />
                <circle cx={15.2} cy={7.8} r={1} style={{ fill: "var(--color-warn)" }} />
              </g>
            ) : null}
            {spec.propKind === "mocap" ? (
              <g>
                <circle cx={-10} cy={3} r={1.6} style={{ fill: "var(--color-good)", stroke: "var(--color-fg)", strokeWidth: 0.7 }} />
                <circle cx={10} cy={3} r={1.6} style={{ fill: "var(--color-good)", stroke: "var(--color-fg)", strokeWidth: 0.7 }} />
              </g>
            ) : null}
            {spec.propKind === "cat" ? (
              <g transform="translate(13.5, 13.5)">
                <circle cx={0} cy={0} r={4.5} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)", strokeWidth: 0.95 }} />
                <polygon points="-3.6,-2.5 -1.6,-6.2 0,-3" style={{ fill: "var(--color-warn)" }} />
                <polygon points="3.6,-2.5 1.6,-6.2 0,-3" style={{ fill: "var(--color-warn)" }} />
                <circle cx={-1.4} cy={0} r={0.8} style={{ fill: "var(--color-fg)" }} />
                <circle cx={1.4} cy={0} r={0.8} style={{ fill: "var(--color-fg)" }} />
              </g>
            ) : null}

            {/* 머리 · 헤어 · 표정 */}
            <g transform={`translate(${isSide ? 1.3 : 0}, -12.8)`}>
              <circle cx={0} cy={-1} r={9.8} style={{ fill: spec.hairFill, stroke: "var(--color-fg)", strokeWidth: 1.15 }} />
              <HairSilhouette archetypeId={archetypeId} hairFill={spec.hairFill} coatFill={spec.coatFill} accentFill={spec.accentFill} />
              {spec.propKind === "headphones" ? (
                <g>
                  <path d="M -9.8 0 A 9.8 9.8 0 0 1 9.8 0" strokeWidth={2.4} style={{ fill: "none", stroke: spec.accentFill }} />
                  <rect x={-11.2} y={-1.5} width={3} height={5} rx={1.3} style={{ fill: spec.accentFill, stroke: "var(--color-fg)", strokeWidth: 0.8 }} />
                  <rect x={8.2} y={-1.5} width={3} height={5} rx={1.3} style={{ fill: spec.accentFill, stroke: "var(--color-fg)", strokeWidth: 0.8 }} />
                </g>
              ) : null}
              {isBack ? (
                <circle cx={0} cy={0.5} r={8.4} style={{ fill: spec.hairFill }} />
              ) : (
                <>
                  <ellipse cx={0} cy={1.2} rx={7.8} ry={7.3} style={{ fill: spec.skinFill, stroke: "var(--color-fg)", strokeWidth: 1.05 }} />
                  {/* 볼 홍조 */}
                  <ellipse cx={-4.6} cy={3.4} rx={1.6} ry={0.9} style={{ fill: "var(--color-accent)", opacity: 0.25 }} />
                  <ellipse cx={4.6} cy={3.4} rx={1.6} ry={0.9} style={{ fill: "var(--color-accent)", opacity: 0.25 }} />
                  {/* 눈 + 생동감 있는 하이라이트 */}
                  <circle cx={-2.8} cy={1.3} r={1.45} style={{ fill: "var(--color-fg)" }} />
                  <circle cx={2.8} cy={1.3} r={1.45} style={{ fill: "var(--color-fg)" }} />
                  <circle cx={-3.2} cy={0.85} r={0.5} style={{ fill: "var(--color-canvas)" }} />
                  <circle cx={2.4} cy={0.85} r={0.5} style={{ fill: "var(--color-canvas)" }} />
                  <path d="M -1.8 4.4 Q 0 5.8 1.8 4.4" strokeWidth={1.05} strokeLinecap="round" style={{ fill: "none", stroke: "var(--color-fg)" }} />
                  {spec.propKind === "visor" ? (
                    <rect x={-6.6} y={-0.8} width={13.2} height={3.6} rx={1.6} style={{ fill: "var(--color-cool)", opacity: 0.85, stroke: "var(--color-fg)", strokeWidth: 0.7 }} />
                  ) : null}
                  {spec.propKind === "glasses" ? (
                    <g strokeWidth={0.95} style={{ fill: "none", stroke: "var(--color-fg)" }}>
                      <circle cx={-2.9} cy={1.3} r={2.35} />
                      <circle cx={2.9} cy={1.3} r={2.35} />
                      <line x1={-0.55} y1={1.3} x2={0.55} y2={1.3} />
                    </g>
                  ) : null}
                  {/* 앞머리 실루엣 */}
                  <path
                    d="M -7.9 -1.4 Q 0 -8.8 7.9 -1.4 Q 3.6 -5.2 0 -2.1 Q -3.6 -5.2 -7.9 -1.4 Z"
                    style={{ fill: spec.hairFill, stroke: "var(--color-fg)", strokeWidth: 0.8 }}
                  />
                </>
              )}
            </g>
          </g>
        </g>

      </svg>

      {/* 가상 스튜디오 동급 투명 배경 전신 크리에이터 일러스트(CSS background-image 전용 · <img> 0건) */}
      <span
        aria-hidden="true"
        data-plaza-cast-sprite={archetypeId}
        data-plaza-cast-pose={walkingNorth ? "walk-up" : pose}
        className="pointer-events-none absolute inset-x-[4%] bottom-[13%] top-[2%] bg-contain bg-bottom bg-no-repeat transition-transform duration-150 motion-reduce:transform-none motion-reduce:transition-none [forced-colors:hidden]"
        style={{
          backgroundImage: `url('${spriteUrl}')`,
          opacity: spriteOpacity,
          transform: spriteTransform,
          filter: spriteFilter,
        }}
      />

      {/* 감정 표현·VFX 배지(캐릭터 위 최상단 레이어) */}
      {emoteId ? (
        <svg width={size} height={size} viewBox="0 0 64 64" focusable="false" className="pointer-events-none absolute inset-0">
          <EmoteBadgeSvg emoteId={emoteId} />
        </svg>
      ) : null}
    </span>
  );
});
