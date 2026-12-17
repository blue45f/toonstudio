// 운세 캐릭터별 무드 색상(hue) — WebtoonStrip·ShareCard·FortunePage 공용 단일 출처.
// 선택 캐릭터의 hue를 결과 영역 CSS 변수(--char-accent 등)로 주입해 데이터·게이지·배지
// 강조색까지 캐릭터 아이덴티티(아라=청록·단우=금빛·레오나=로즈·가온=코발트)를 입힌다.

export const CHAR_HUE: Record<string, number> = {
  ara: 162,
  danwoo: 70,
  leona: 348,
  gaon: 245,
};

const FALLBACK_HUE = 42; // persimmon 계열(기본 accent에 근접)

export function charHue(id: string | null | undefined): number {
  return (id ? CHAR_HUE[id] : undefined) ?? FALLBACK_HUE;
}

export function charAccent(hue: number): string {
  // 고정 명도 0.74는 라이트 테마에서 텍스트 대비가 2.2:1 안팎이라
  // 테마별로 명도를 나눈다 (color-scheme은 디자인 테마가 선언한다).
  return `light-dark(oklch(0.47 0.14 ${hue}), oklch(0.74 0.16 ${hue}))`;
}
export function charAccentSoft(hue: number): string {
  return `light-dark(oklch(0.47 0.14 ${hue} / 0.14), oklch(0.74 0.16 ${hue} / 0.16))`;
}

// 결과 컨테이너에 주입할 CSS 변수 묶음
export function charThemeVars(id: string | null | undefined): React.CSSProperties {
  const hue = charHue(id);
  return {
    ["--char-accent" as string]: charAccent(hue),
    ["--char-accent-soft" as string]: charAccentSoft(hue),
    ["--char-hue" as string]: String(hue),
  } as React.CSSProperties;
}
