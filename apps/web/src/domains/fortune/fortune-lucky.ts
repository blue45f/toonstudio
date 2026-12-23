// 행운 색·방향·시간 값을 그림으로 바꾸는 표와 계산. 엔진이 내는 한국어 값을 그대로 받는다.

/** 색 견본은 꾸밈색이 아니라 '행운 색' 값 자체라서 의미 색 토큰 대신 실제 색을 쓴다. */
const LUCKY_SWATCH: Record<string, string> = {
  연두색: "oklch(0.8 0.17 125)",
  초록색: "oklch(0.62 0.16 150)",
  붉은색: "oklch(0.58 0.2 27)",
  황금색: "oklch(0.78 0.15 85)",
  금색: "oklch(0.78 0.15 85)",
  은백색: "oklch(0.9 0.01 250)",
  은색: "oklch(0.78 0.01 250)",
  검은색: "oklch(0.2 0.01 260)",
  보라색: "oklch(0.52 0.18 305)",
  청록색: "oklch(0.65 0.11 195)",
  주황색: "oklch(0.7 0.18 50)",
  푸른색: "oklch(0.58 0.16 250)",
};

export function luckySwatch(color: string): string | null {
  return LUCKY_SWATCH[color.trim()] ?? null;
}

const BEARING: Record<string, number> = {
  북쪽: 0, 북동쪽: 45, 동쪽: 90, 남동쪽: 135, 남쪽: 180, 남서쪽: 225, 서쪽: 270, 북서쪽: 315,
};

/** 북쪽을 위로 둔 나침반 각도(도). 모르는 값이면 null. */
export function luckyBearing(direction: string): number | null {
  return BEARING[direction.trim()] ?? null;
}

export interface LuckyHours {
  readonly half: "오전" | "오후";
  readonly from: number;
  readonly to: number;
}

/** "오후 07시 ~ 09시" → { half: "오후", from: 7, to: 9 }. 형식이 다르면 null. */
export function luckyHours(time: string): LuckyHours | null {
  const match = /^(오전|오후)\s*(\d{1,2})시\s*~\s*(\d{1,2})시$/u.exec(time.trim());
  if (!match) return null;
  const from = Number(match[2]);
  const to = Number(match[3]);
  if (from < 1 || from > 12 || to < 1 || to > 12) return null;
  return { half: match[1] as LuckyHours["half"], from, to };
}

/** 12시간 시계판에서 두 시각 사이를 채우는 부채꼴 경로. */
export function clockWedge(from: number, to: number, center: number, radius: number): string {
  const point = (hour: number) => {
    const angle = (hour / 12) * Math.PI * 2;
    return `${(center + Math.sin(angle) * radius).toFixed(2)} ${(center - Math.cos(angle) * radius).toFixed(2)}`;
  };
  const large = (to - from + 12) % 12 > 6 ? 1 : 0;
  return `M${center} ${center}L${point(from)}A${radius} ${radius} 0 ${large} 1 ${point(to)}Z`;
}
