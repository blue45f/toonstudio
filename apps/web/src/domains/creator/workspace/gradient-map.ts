/**
 * Studio Gradient Map Engine
 * 포토샵 "그라디언트 맵(Gradient Map)" 보정 — 각 픽셀의 휘도(0..1)를 여러 색 스톱으로 이뤄진
 * 그라디언트에 대응시켜 색을 갈아끼운다(듀오톤의 확장판: 2색 보간을 N색 다단 보간으로).
 * 256칸 색 LUT(RGB)를 미리 구워 r/g/b를 한 번에 매핑하고 알파는 보존한다.
 * 항등에 가까운 흑→백 매핑이어도 결과는 흑백화이므로 듀오톤처럼 "항상 적용"한다.
 * Konva/DOM 의존 없음 — StudioPage 캔버스 로직과 단위 테스트가 공유한다.
 * 전부 순수·결정적(랜덤 없음).
 */

// ---------------------------------------------------------------------------
// 색 유틸 — #rrggbb 한정 파싱/직렬화(모듈 자급자족, studio-filters에서는 타입만 가져온다)
// ---------------------------------------------------------------------------

// #rgb / #rrggbb 허용 정규식.
const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export const MAX_GRADIENT_STOPS = 1024;

/**
 * 색 문자열 정규화 — #rgb는 #rrggbb로 확장하고 소문자로 맞춘다.
 * 유효하지 않은 입력은 null(스톱 거르기에 사용).
 */
export function normalizeColor(v: unknown): string | null {
  if (typeof v !== "string" || !HEX_RE.test(v)) return null;
  const body = v.slice(1).toLowerCase();
  if (body.length === 3) {
    const r = body[0]!;
    const g = body[1]!;
    const b = body[2]!;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return `#${body}`;
}

// ---------------------------------------------------------------------------
// 타입·기본값
// ---------------------------------------------------------------------------

/** 그라디언트 색 스톱 — pos 0..1(위치), color #rrggbb. */
export type GradientStop = { pos: number; color: string };

/** 그라디언트 맵 — 색 스톱 2개 이상(pos 오름차순). */
export type GradientMap = { stops: GradientStop[] };

/** 항등에 가까운 흑→백 흑백 매핑 — [{0,#000000},{1,#ffffff}]. */
export const DEFAULT_GRADIENT_MAP: GradientMap = {
  stops: [
    { pos: 0, color: "#000000" },
    { pos: 1, color: "#ffffff" },
  ],
};

/** 새 DEFAULT_GRADIENT_MAP 복제본(공유 배열/객체 변형 방지). */
export function defaultMapCopy(): GradientMap {
  return { stops: DEFAULT_GRADIENT_MAP.stops.map((s) => ({ pos: s.pos, color: s.color })) };
}

// ---------------------------------------------------------------------------
// 정규화·항등 판정
// ---------------------------------------------------------------------------

/**
 * 외부 입력/저장본 안전장치 — 다음을 보장한 새 그라디언트 맵을 반환한다.
 *   1) pos가 유한 숫자·color가 유효 헥스인 스톱만 채택(pos는 0..1 클램프, color 정규화)
 *   2) pos 기준 오름차순 정렬(동률은 안정적으로 원래 순서 유지)
 *   3) 유효 스톱이 2개 미만이면 DEFAULT(흑→백)
 *   4) 양끝 pos를 0·1로 강제 — 첫 스톱 pos>0이면 0으로, 마지막 스톱 pos<1이면 1로 당긴다
 * (색은 정규화만 하고 보간하지 않으므로 LUT가 끝을 정확히 잡는다.)
 */
export function normalizeGradientMap(g?: Partial<GradientMap> | null): GradientMap {
  const rawStops = g && typeof g === "object" && Array.isArray(g.stops) ? g.stops : null;
  if (!rawStops) return defaultMapCopy();

  // 1) 유효 스톱만 채택.
  const valid: GradientStop[] = [];
  for (let i = 0; i < Math.min(rawStops.length, MAX_GRADIENT_STOPS); i++) {
    const s = rawStops[i];
    if (!s || typeof s !== "object") continue;
    const pos = (s as GradientStop).pos;
    const color = normalizeColor((s as GradientStop).color);
    if (typeof pos !== "number" || !Number.isFinite(pos) || color === null) continue;
    valid.push({ pos: Math.min(1, Math.max(0, pos)), color });
  }

  // 3) 최소 2 스톱 보장(없으면 기본).
  if (valid.length < 2) return defaultMapCopy();

  // 2) pos 오름차순 안정 정렬.
  const sorted = valid
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.pos - b.s.pos || a.i - b.i)
    .map((e) => e.s);

  // 4) 양끝 pos를 0/1로 강제(끝 스톱 위치만 당김, 색은 유지).
  sorted[0] = { pos: 0, color: sorted[0]!.color };
  sorted[sorted.length - 1] = { pos: 1, color: sorted[sorted.length - 1]!.color };

  return { stops: sorted };
}

// ---------------------------------------------------------------------------
// 웹툰 색감 프리셋 — 첫 항목은 흑백(DEFAULT), 나머지는 자주 쓰는 그라디언트 맵.
// 모든 map은 normalizeGradientMap을 통과(양끝 0/1, 색 정규화, 2+ 스톱).
// ---------------------------------------------------------------------------

export type GradientMapPreset = { id: string; label: string; tip: string; map: GradientMap };

export const GRADIENT_MAP_PRESETS: GradientMapPreset[] = [
  {
    id: "mono",
    label: "흑백",
    tip: "밝기를 그대로 검정에서 흰색으로 옮기는 기본 흑백 변환이에요.",
    map: normalizeGradientMap(DEFAULT_GRADIENT_MAP),
  },
  {
    id: "sepia",
    label: "세피아",
    tip: "어둠은 짙은 갈색, 빛은 따뜻한 크림색으로 물들이는 고전 세피아 톤.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#1a0f00" },
        { pos: 1, color: "#fff1cf" },
      ],
    }),
  },
  {
    id: "teal-orange",
    label: "시네마 틸오렌지",
    tip: "그림자는 청록, 중간톤은 탁한 청록, 하이라이트는 주황으로 가는 블록버스터 룩.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#06243a" },
        { pos: 0.5, color: "#3a6b7a" },
        { pos: 1, color: "#ffb066" },
      ],
    }),
  },
  {
    id: "cyberpunk",
    label: "사이버펑크",
    tip: "보라에서 청록, 핑크로 흐르는 네온 사이버펑크 색감.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#2a0a4a" },
        { pos: 0.5, color: "#15c6c6" },
        { pos: 1, color: "#ff2fb0" },
      ],
    }),
  },
  {
    id: "sunset",
    label: "석양",
    tip: "검정에서 자주, 주황, 노랑으로 타오르는 해 질 녘 4색 그라디언트.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#000000" },
        { pos: 0.35, color: "#5a1a4a" },
        { pos: 0.7, color: "#e0662a" },
        { pos: 1, color: "#ffe07a" },
      ],
    }),
  },
  {
    id: "gold",
    label: "골드",
    tip: "어둠은 짙은 갈색, 빛은 금빛으로 빛나는 황금 듀오톤.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#1c1200" },
        { pos: 0.5, color: "#9c6b1a" },
        { pos: 1, color: "#ffe9a3" },
      ],
    }),
  },
  {
    id: "ice-blue",
    label: "아이스블루",
    tip: "남청에서 하늘색, 흰색으로 식어 가는 서늘한 얼음 색감.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#06183a" },
        { pos: 0.5, color: "#4a8fd6" },
        { pos: 1, color: "#eaf6ff" },
      ],
    }),
  },
  {
    id: "duotone-pink",
    label: "듀오톤 핑크",
    tip: "어둠은 짙은 자주, 빛은 부드러운 분홍으로 물드는 핑크 듀오톤.",
    map: normalizeGradientMap({
      stops: [
        { pos: 0, color: "#2a0820" },
        { pos: 1, color: "#ffc2dd" },
      ],
    }),
  },
];
