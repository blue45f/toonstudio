import type {
  ChromaticBalanceAuditInput, OklchColor,
} from "./editorial-moodboard-engine";

export const EDITORIAL_MOODBOARD_PRESET_IDS = [
  "seoul-vermilion-ink", "kyoto-lacquer-gold", "youth-cobalt-citrus", "rofan-emerald-champagne",
  "noir-obsidian-amber", "slice-terracotta-mint", "fantasy-viridian-copper", "hanok-dancheong-hanji",
] as const;
export const PIGMENT_ROLE_IDS = ["ground", "surface", "ink", "domain", "accent"] as const;

export function requireFiniteMoodboard(values: readonly number[]): void {
  if (values.some((value) => !Number.isFinite(value))) throw new RangeError("색상·비율은 유한한 수여야 해요.");
}

export function requireOpaqueMoodboardColors(...colors: readonly OklchColor[]): void {
  if (colors.some((color) => (color.alpha ?? 1) !== 1)) throw new RangeError("대비 예제는 불투명 안료만 지원해요. 투명색은 합성 배경 검사가 필요해요.");
}

export function assertChromaticInput(input?: ChromaticBalanceAuditInput): void {
  if (input?.presetId && !EDITORIAL_MOODBOARD_PRESET_IDS.includes(input.presetId)) throw new RangeError("등록되지 않은 프리셋이에요.");
  const extras = input?.extraSamples ?? [];
  if (extras.length > 256) throw new RangeError("추가 색상 상한은 256개예요.");
  const ids = new Set<string>([...PIGMENT_ROLE_IDS, "on-accent"]);
  const colors: OklchColor[] = [];
  for (const role of PIGMENT_ROLE_IDS) { const color = input?.pigmentOverrides?.[role]; if (color) colors.push(color); }
  if (input?.onAccentOverride) colors.push(input.onAccentOverride);
  for (const sample of extras) {
    if (!sample.id.trim() || sample.id.length > 256 || ids.has(sample.id) || Object.hasOwn(Object.prototype, sample.id)) throw new RangeError("추가 색상 ID는 고유하며 예약 이름을 사용할 수 없어요.");
    ids.add(sample.id);
    if (sample.labelKo.length > 4096 || sample.labelEn.length > 4096) throw new RangeError("색상 설명 상한은 4096자예요.");
    colors.push(sample.color);
  }
  for (const color of colors) {
    requireFiniteMoodboard([color.l, color.c, color.h, color.alpha ?? 1]);
    if (color.l < 0 || color.l > 1 || color.c < 0 || color.c > 0.4 || Math.abs(color.h) > 36000 || (color.alpha ?? 1) < 0 || (color.alpha ?? 1) > 1) throw new RangeError("색상 입력이 예제 범위를 벗어났어요.");
  }
  requireOpaqueMoodboardColors(...colors);
  requireFiniteMoodboard(Object.values(input?.ratio ?? {}).filter((value) => value !== undefined));
}

export function assertPosterText(text: string): string {
  if (text.length > 4096) throw new RangeError("포스터 원문 상한은 4096자예요.");
  return text;
}
