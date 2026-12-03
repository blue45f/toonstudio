/**
 * 사람 도장: 원 + 직군 선 아이콘 + 상태 모양. 얼굴·몸을 그리지 않는다.
 * 상태는 선 굵기가 아니라 표지 유무로 가른다(고리는 모두 1.5px):
 * 지금 가능 = 실선 고리 + 오른쪽 위 꽉 찬 사각 표지 · 일정 맞춰 = 실선 고리 · 마감 중 = 이중 고리 + 흐린 아이콘.
 * 10–30분 전 소식은 오른쪽 위 60°가 끊긴 고리 + 전체 .7, 예시는 점선 고리.
 * 장식 그림이라 aria-hidden — 이름·상태 글은 부르는 쪽이 붙인다.
 */

import { createElement } from "react";

import { iconForRole } from "./plaza-guild-icons";
import type { ExtendedWebtoonRoleCode, Freshness, PlazaAvailability } from "./plaza-types";

export type PlazaGlyphKind = "person" | "me" | "example";

export interface PlazaPersonGlyphProps {
  readonly roleCode: ExtendedWebtoonRoleCode | null;
  readonly availability: PlazaAvailability | null;
  /** 기본 person. me = 걷는 나(채운 원), example = 예시(점선). */
  readonly kind?: PlazaGlyphKind;
  readonly freshness?: Freshness;
  /** 화면 px. 지도 40 · 목록 28 · 범례 16. */
  readonly size?: number;
  readonly className?: string;
}

const C = 20;
const RING_R = 19.25;
const INNER_R = 15.75;
const RING_LEN = 2 * Math.PI * RING_R;
/** 오른쪽 위 60°(-75°~-15°)를 비운 고리. */
const RECENT_DASH = `${(RING_LEN * 300) / 360} ${(RING_LEN * 60) / 360}`;

export function PlazaPersonGlyph({
  roleCode,
  availability,
  kind = "person",
  freshness = "fresh",
  size = 40,
  className,
}: PlazaPersonGlyphProps) {
  const iconSize = Math.max(8, Math.round(size * 0.45));
  const isMe = kind === "me";
  const isExample = kind === "example";
  const recent = !isMe && freshness === "recent";
  const deadline = !isMe && availability === "on-deadline";
  const now = !isMe && availability === "now";
  const ringStroke = isExample ? "var(--color-fg-3)" : "var(--color-line-strong)";
  const ringDash = isExample ? "4 3" : recent ? RECENT_DASH : undefined;
  const glyphState = isMe ? "me" : (availability ?? "unknown");

  return (
    <span
      aria-hidden="true"
      data-plaza-glyph={glyphState}
      data-plaza-glyph-kind={kind}
      data-freshness={recent ? "recent" : "fresh"}
      className={`relative inline-flex shrink-0 items-center justify-center${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size, opacity: recent ? 0.7 : undefined }}
    >
      <svg className="absolute inset-0 overflow-visible" width={size} height={size} viewBox="0 0 40 40" focusable="false">
        {isMe ? (
          <circle cx={C} cy={C} r={20} style={{ fill: "var(--color-fg)" }} />
        ) : (
          <>
            <circle
              data-plaza-glyph-ring="outer"
              cx={C}
              cy={C}
              r={RING_R}
              strokeWidth={1.5}
              strokeDasharray={ringDash}
              transform={recent && !isExample ? `rotate(-15 ${C} ${C})` : undefined}
              style={{ fill: isExample ? "var(--color-panel)" : "var(--color-canvas)", stroke: ringStroke }}
            />
            {deadline ? (
              <circle
                data-plaza-glyph-ring="inner"
                cx={C}
                cy={C}
                r={INNER_R}
                strokeWidth={1.5}
                strokeDasharray={isExample ? "4 3" : undefined}
                style={{ fill: "none", stroke: ringStroke }}
              />
            ) : null}
            {now ? <rect data-plaza-glyph-marker="now" x={31} y={3} width={6} height={6} style={{ fill: "var(--color-good)" }} /> : null}
          </>
        )}
      </svg>
      {createElement(iconForRole(roleCode), {
        size: iconSize,
        strokeWidth: 1.5,
        className: "relative",
        style: { color: isMe ? "var(--color-canvas)" : "var(--color-fg)", opacity: deadline ? 0.5 : undefined },
      })}
    </span>
  );
}
