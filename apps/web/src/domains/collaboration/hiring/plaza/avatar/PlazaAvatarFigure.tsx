/**
 * 구인 광장 캐릭터 보기의 전신 캐릭터 벡터 렌더러.
 * 발밑 고리는 사람 도장(PlazaPersonGlyph)과 같은 상태 모양을 쓴다: 지금 가능 = 사각 표지, 일정 맞춰 = 고리만, 마감 중 = 이중 고리 + 흐린 몸.
 * 색은 테마 토큰만 쓰고, 직군 소품·진행 방향·걷기 먼지·반응 표지를 한 장의 SVG로 그린다.
 */

import { memo } from "react";

import type {
  Freshness,
  PlazaAvatarArchetypeId,
  PlazaAvailability,
  PlazaEmoteId,
  PlazaFacing,
} from "../plaza-types";

import { getArchetypeSpec } from "./plaza-avatar-catalog";

export interface PlazaAvatarFigureProps {
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly availability?: PlazaAvailability | null;
  readonly freshness?: Freshness;
  readonly facing?: PlazaFacing;
  readonly moving?: boolean;
  readonly emoteId?: PlazaEmoteId | null;
  /** 받기만 한다. 예전 분수대 꾸밈 효과는 없앴다(셸이 아직 넘기는 값). */
  readonly auraActive?: boolean;
  readonly kind?: "person" | "example" | "me";
  readonly size?: number;
}

function EmoteBadgeSvg({ emoteId }: { readonly emoteId: PlazaEmoteId }) {
  switch (emoteId) {
    case "sparkle-focus":
      return (
        <g data-plaza-emote="sparkle-focus">
          <path d="M 48 6 L 50 12 L 56 14 L 50 16 L 48 22 L 46 16 L 40 14 L 46 12 Z" style={{ fill: "var(--color-accent)" }} />
          <circle cx={15} cy={14} r={2.5} style={{ fill: "var(--color-warn)" }} />
        </g>
      );
    case "ink-slash":
      return (
        <g data-plaza-emote="ink-slash">
          <path d="M 10 24 Q 32 4 54 18" strokeWidth={2.5} strokeLinecap="round" style={{ fill: "none", stroke: "var(--color-cool)" }} />
          <path d="M 14 14 Q 34 2 52 10" strokeWidth={1.5} strokeLinecap="round" style={{ fill: "none", stroke: "var(--color-accent)" }} />
        </g>
      );
    case "coffee-cheers":
      return (
        <g data-plaza-emote="coffee-cheers">
          <rect x={44} y={9} width={10} height={11} rx={2} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)", strokeWidth: 1 }} />
          <path d="M 54 12 C 57 12 57 17 54 17" style={{ fill: "none", stroke: "var(--color-fg)", strokeWidth: 1.2 }} />
          <path d="M 47 6 Q 48 3 49 6 M 51 6 Q 52 3 53 6" style={{ fill: "none", stroke: "var(--color-fg-2)", strokeWidth: 1 }} />
        </g>
      );
    case "heart-synergy":
      return (
        <path
          data-plaza-emote="heart-synergy"
          d="M 49 18 C 49 18 42 13 42 9.5 C 42 7.5 44 6 46 6 C 47.5 6 48.5 7 49 8 C 49.5 7 50.5 6 52 6 C 54 6 56 7.5 56 9.5 C 56 13 49 18 49 18 Z"
          style={{ fill: "var(--color-accent)" }}
        />
      );
    case "victory-jump":
      return (
        <g data-plaza-emote="victory-jump">
          <polygon points="49,4 51,9 56,9 52,12.5 53.5,18 49,14.5 44.5,18 46,12.5 42,9 47,9" style={{ fill: "var(--color-good)" }} />
          <circle cx={14} cy={12} r={2} style={{ fill: "var(--color-accent)" }} />
        </g>
      );
    case "pd-stamp":
      return (
        <g data-plaza-emote="pd-stamp">
          <circle cx={49} cy={12} r={7} strokeWidth={1.6} style={{ fill: "var(--color-canvas)", stroke: "var(--color-good)" }} />
          <path d="M 45.5 12 L 48 14.5 L 52.5 9.5" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={{ fill: "none", stroke: "var(--color-good)" }} />
        </g>
      );
    default:
      return null;
  }
}

/** 바닥 고리 둘레(타원 rx19·ry5.5)의 300°를 그리고 60°를 비운다(10–30분 전 소식). */
const RECENT_RING_DASH = "69 14";

export const PlazaAvatarFigure = memo(function PlazaAvatarFigure({
  archetypeId,
  availability = null,
  freshness = "fresh",
  facing = "down",
  moving = false,
  emoteId = null,
  kind = "person",
  size = 48,
}: PlazaAvatarFigureProps) {
  const spec = getArchetypeSpec(archetypeId);
  const flipX = facing === "left" ? -1 : 1;
  const isBack = facing === "up";
  const isSide = facing === "left" || facing === "right";
  const strideLift = moving ? -2.2 : 0;
  const isMe = kind === "me";
  const isExample = kind === "example";
  const recent = freshness === "recent" && kind === "person";
  const deadline = !isMe && availability === "on-deadline";
  const now = !isMe && availability === "now";
  // 상태는 색이 아니라 표지 유무로 가른다(L9): 고리는 셋 다 1.5px, 지금 가능 = 사각 표지, 마감 중 = 이중 고리 + 흐린 몸.
  const ringStroke = isMe ? "var(--color-accent)" : isExample ? "var(--color-fg-3)" : "var(--color-line-strong)";
  const ringDash = isExample ? "3 2.5" : recent ? RECENT_RING_DASH : undefined;
  const figureState = isMe ? "me" : (availability ?? "unknown");

  return (
    <span
      aria-hidden="true"
      data-plaza-avatar-figure={archetypeId}
      data-plaza-avatar-kind={kind}
      data-plaza-figure-state={figureState}
      data-facing={facing}
      className="pointer-events-none relative inline-flex shrink-0 items-center justify-center select-none"
      style={{ width: `${size}px`, height: `${size}px`, opacity: recent ? 0.7 : 1 }}
    >
      <svg width={size} height={size} viewBox="0 0 64 64" focusable="false">
        {/* 발밑 고리: 상태 모양 */}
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
          <rect data-plaza-figure-marker="now" x={47} y={46} width={6} height={6} style={{ fill: "var(--color-good)", stroke: "var(--color-canvas)", strokeWidth: 1 }} />
        ) : null}

        {/* 걷기 먼지 */}
        {moving ? (
          <g data-plaza-dust="true" opacity={0.65}>
            <circle cx={20} cy={55} r={2.6} style={{ fill: "var(--color-line-strong)" }} />
            <circle cx={44} cy={56} r={2.1} style={{ fill: "var(--color-line-strong)" }} />
          </g>
        ) : null}

        <g opacity={deadline ? 0.5 : 1}>
          {/* 전신 5.8등신 크리에이터 캐릭터 */}
          <g transform={`translate(32, ${32 + strideLift}) scale(${flipX}, 1)`}>
            {/* 망토/코트 뒷자락 */}
            <path
              d="M -9 -2 Q -14 12 -11 20 L 11 20 Q 14 12 9 -2 Z"
              strokeWidth={1.2}
              strokeLinejoin="round"
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)", opacity: 0.92 }}
            />

            {/* 양다리 */}
            <rect
              x={-6.2}
              y={11}
              width={4.6}
              height={11}
              rx={2.2}
              transform={moving ? "rotate(-14 -4 11)" : undefined}
              style={{ fill: "var(--color-fg)", stroke: "var(--color-canvas)", strokeWidth: 0.7 }}
            />
            <rect
              x={1.6}
              y={11}
              width={4.6}
              height={11}
              rx={2.2}
              transform={moving ? "rotate(14 4 11)" : undefined}
              style={{ fill: "var(--color-fg)", stroke: "var(--color-canvas)", strokeWidth: 0.7 }}
            />

            {/* 상의 재킷 */}
            <path
              d="M -8.5 -3 L 8.5 -3 L 7.2 12.5 L -7.2 12.5 Z"
              strokeWidth={1.25}
              strokeLinejoin="round"
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)" }}
            />
            {/* 스튜디오 네임카드/스카프 포인트 */}
            <path d="M -3.5 -3 L 3.5 -3 L 1.8 4 L -1.8 4 Z" style={{ fill: spec.accentFill }} />

            {/* 양팔 */}
            <rect
              x={-11.5}
              y={-2}
              width={3.8}
              height={11}
              rx={1.9}
              transform={moving ? "rotate(18 -10 -2)" : "rotate(8 -10 -2)"}
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)", strokeWidth: 1 }}
            />
            <rect
              x={7.7}
              y={-2}
              width={3.8}
              height={11}
              rx={1.9}
              transform={emoteId ? "rotate(-45 9 -2)" : moving ? "rotate(-18 9 -2)" : "rotate(-10 9 -2)"}
              style={{ fill: spec.coatFill, stroke: "var(--color-fg)", strokeWidth: 1 }}
            />

            {/* 직군별 시그니처 창작 소품 */}
            {spec.propKind === "stylus" ? (
              <line x1={11} y1={7} x2={18} y2={-4} strokeWidth={2} strokeLinecap="round" style={{ stroke: spec.accentFill }} />
            ) : null}
            {spec.propKind === "espresso" ? (
              <rect x={10.5} y={4} width={5.5} height={6} rx={1.2} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)", strokeWidth: 0.9 }} />
            ) : null}
            {spec.propKind === "beret" ? (
              <ellipse cx={12} cy={7.5} rx={4.8} ry={3.2} style={{ fill: "var(--color-card)", stroke: "var(--color-fg)", strokeWidth: 0.9 }} />
            ) : null}
            {spec.propKind === "cat" ? (
              <g transform="translate(13, 14)">
                <circle cx={0} cy={0} r={4.2} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)", strokeWidth: 0.9 }} />
                <polygon points="-3.5,-2.5 -1.5,-6 0,-3" style={{ fill: "var(--color-warn)" }} />
                <polygon points="3.5,-2.5 1.5,-6 0,-3" style={{ fill: "var(--color-warn)" }} />
              </g>
            ) : null}

            {/* 소두(5.8등신) 머리 & 헤어 */}
            <g transform={`translate(${isSide ? 1.2 : 0}, -12.5)`}>
              <circle cx={0} cy={-1} r={9.4} style={{ fill: spec.hairFill, stroke: "var(--color-fg)", strokeWidth: 1.15 }} />
              {spec.propKind === "beret" ? (
                <ellipse cx={-1.5} cy={-9.5} rx={8.5} ry={3.4} transform="rotate(-10)" style={{ fill: spec.coatFill, stroke: "var(--color-fg)", strokeWidth: 1 }} />
              ) : null}
              {spec.propKind === "headphones" ? (
                <path d="M -9.5 0 A 9.5 9.5 0 0 1 9.5 0" strokeWidth={2.2} style={{ fill: "none", stroke: spec.accentFill }} />
              ) : null}
              {isBack ? (
                <circle cx={0} cy={0.5} r={8.2} style={{ fill: spec.hairFill }} />
              ) : (
                <>
                  <ellipse cx={0} cy={1} rx={7.6} ry={7.2} style={{ fill: spec.skinFill, stroke: "var(--color-fg)", strokeWidth: 1.05 }} />
                  {/* 눈·표정 */}
                  <circle cx={-2.8} cy={1.2} r={1.25} style={{ fill: "var(--color-fg)" }} />
                  <circle cx={2.8} cy={1.2} r={1.25} style={{ fill: "var(--color-fg)" }} />
                  <path d="M -1.8 4.3 Q 0 5.6 1.8 4.3" strokeWidth={1} strokeLinecap="round" style={{ fill: "none", stroke: "var(--color-fg)" }} />
                  {spec.propKind === "visor" ? (
                    <rect x={-6.4} y={-0.8} width={12.8} height={3.4} rx={1.4} style={{ fill: "var(--color-cool)", opacity: 0.82 }} />
                  ) : null}
                  {spec.propKind === "glasses" ? (
                    <g strokeWidth={0.9} style={{ fill: "none", stroke: "var(--color-fg)" }}>
                      <circle cx={-2.9} cy={1.2} r={2.2} />
                      <circle cx={2.9} cy={1.2} r={2.2} />
                      <line x1={-0.7} y1={1.2} x2={0.7} y2={1.2} />
                    </g>
                  ) : null}
                  {/* 앞머리 실루엣 */}
                  <path
                    d="M -7.6 -1.5 Q 0 -8.5 7.6 -1.5 Q 3.5 -5.2 0 -2.4 Q -3.5 -5.2 -7.6 -1.5 Z"
                    style={{ fill: spec.hairFill, stroke: "var(--color-fg)", strokeWidth: 0.8 }}
                  />
                </>
              )}
            </g>
          </g>
        </g>

        {/* 감정 표현·VFX 배지 */}
        {emoteId ? <EmoteBadgeSvg emoteId={emoteId} /> : null}
      </svg>
    </span>
  );
});
