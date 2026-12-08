import { genreColor } from "./genre-color";

const HEX_COLOR_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu;

function isDarkOrUnsetStop(color: string | undefined): boolean {
  if (!color) return true;
  const trimmed = color.trim();
  if (!trimmed) return true;
  const match = HEX_COLOR_PATTERN.exec(trimmed);
  if (!match) return false;
  const raw = match[1]!;
  const hex =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => `${ch}${ch}`)
          .join("")
      : raw;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  // 상대 휘도가 52 미만이면 어두운 단색(검은 타일처럼 보임)으로 간주해 장르 색으로 보강한다.
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma < 52;
}

/**
 * 작품 표지 그라디언트가 비어 있거나 과도하게 어두워 검은 사각형으로 보이지 않도록
 * 장르 스펙트럼 색상을 바닥선으로 섞어 안전한 두 색 정지점을 돌려준다.
 */
export function resolveSafeCoverStops(input: {
  readonly cover?: readonly [string, string] | null;
  readonly genres?: readonly string[];
}): readonly [string, string] {
  const primaryGenre = input.genres?.[0] || "판타지";
  const secondaryGenre = input.genres?.[1] || primaryGenre;
  const safeFromFallback = genreColor(primaryGenre, 0.56);
  const safeToFallback = genreColor(secondaryGenre, 0.42);
  const rawFrom = input.cover?.[0];
  const rawTo = input.cover?.[1];

  const from = isDarkOrUnsetStop(rawFrom)
    ? safeFromFallback
    : `color-mix(in oklch, ${rawFrom} 84%, ${safeFromFallback})`;
  const to = isDarkOrUnsetStop(rawTo)
    ? safeToFallback
    : `color-mix(in oklch, ${rawTo} 80%, ${safeToFallback})`;
  return [from, to] as const;
}

export function buildSafeCoverBackground(input: {
  readonly cover?: readonly [string, string] | null;
  readonly genres?: readonly string[];
  readonly angleDeg?: number;
}): string {
  const [from, to] = resolveSafeCoverStops(input);
  return `linear-gradient(${input.angleDeg ?? 145}deg, ${from}, ${to})`;
}
