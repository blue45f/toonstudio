/** UI palettes only: never apply these tokens to document content or export pixels. */
export const THEME_IDS = [
  "aurora", "blossom", "starlight",
  "dark", "light", "graphite", "midnight", "sepia", "contrast",
] as const;
export type DesignTheme = (typeof THEME_IDS)[number];
export type Theme = "dark" | "light";
export type ThemePreference = DesignTheme | "system";
export type StudioThemePreference = ThemePreference | "inherit";
export type AppearanceScope = "site" | "studio";
export type ThemeGroup = "signature" | "classic" | "accessibility";
export type ThemeMotif = "ribbon" | "petal" | "constellation" | "ink" | "paper" | "graphite" | "moon" | "film" | "focus";

export interface AppearancePreferences {
  preference: ThemePreference;
  studioPreference: StudioThemePreference;
}

export interface ThemePreset {
  id: DesignTheme;
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
  mode: Theme;
  chrome: string;
  group: ThemeGroup;
  motif: ThemeMotif;
}

// 첫 방문은 다중 안료 시그니처(오로라)에서 시작하고 Studio는 사이트 선택을 상속한다. 저장된 선택은 보존한다.
export const DEFAULT_APPEARANCE: AppearancePreferences = { preference: "aurora", studioPreference: "inherit" };
/** 빠른 밝기 전환에서 사용하는 어두운 잉크 테마. */
export const BRAND_DARK_THEME: DesignTheme = "dark";
export const THEME_STORAGE_KEY = "toonstudio-theme";
export const THEME_PRESETS = [
  { id: "aurora", ko: "오로라", en: "Aurora", descriptionKo: "오로라 스펙트럼 — 코발트·코랄·에메랄드·앰버 다중 안료가 빛나는 창작 작업실", descriptionEn: "Luminous Spectrum — vibrant cobalt, coral, emerald and amber studio workspace", mode: "light", chrome: "#eff7fe", group: "signature", motif: "ribbon" },
  { id: "blossom", ko: "블로섬", en: "Blossom", descriptionKo: "선명한 로즈 카민과 보태니컬 틸·앰버가 어우러진 화사한 창작 테마", descriptionEn: "Vibrant rose carmine, botanical teal and warm luminous petal highlights", mode: "light", chrome: "#fef3f2", group: "signature", motif: "petal" },
  { id: "starlight", ko: "스타라이트", en: "Starlight", descriptionKo: "깊은 사파이어 밤하늘 위 시안·코랄·앰버 스펙트럼이 빛나는 작업실", descriptionEn: "Midnight sapphire studio lit by cyan, coral and amber spectral highlights", mode: "dark", chrome: "#070a14", group: "signature", motif: "constellation" },
  { id: "dark", ko: "잉크", en: "Ink", descriptionKo: "따뜻한 잉크와 주홍빛 포인트", descriptionEn: "Warm ink with a persimmon accent", mode: "dark", chrome: "#100d0b", group: "classic", motif: "ink" },
  { id: "light", ko: "페이퍼", en: "Paper", descriptionKo: "밝은 종이 위의 선명한 도구", descriptionEn: "Clear tools on a bright paper surface", mode: "light", chrome: "#f7f5ef", group: "classic", motif: "paper" },
  { id: "graphite", ko: "그래파이트", en: "Graphite", descriptionKo: "색 판단을 위한 중성 회색 작업실", descriptionEn: "Neutral gray workspace for color work", mode: "dark", chrome: "#202020", group: "classic", motif: "graphite" },
  { id: "midnight", ko: "미드나이트", en: "Midnight", descriptionKo: "짙은 남색과 차분한 푸른 포인트", descriptionEn: "Deep navy with a quiet blue accent", mode: "dark", chrome: "#101724", group: "classic", motif: "moon" },
  { id: "sepia", ko: "세피아", en: "Sepia", descriptionKo: "부드러운 종이색과 따뜻한 브라운", descriptionEn: "Soft paper tones and warm brown", mode: "light", chrome: "#eee5d4", group: "classic", motif: "film" },
  { id: "contrast", ko: "고대비", en: "High contrast", descriptionKo: "또렷한 2px 경계와 10:1 이상 초고대비 글자·포커스 링", descriptionEn: "Razor-sharp 2px boundaries, 10:1+ primary ink and high-visibility focus rings", mode: "dark", chrome: "#050505", group: "accessibility", motif: "focus" },
] as const satisfies ReadonlyArray<ThemePreset>;

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || THEME_IDS.some((id) => id === value);
}

/** Accept only known preference fields; retain the old dark/light storage envelope. */
export function normalizeAppearance(value: unknown): AppearancePreferences {
  if (!value || typeof value !== "object") return { ...DEFAULT_APPEARANCE };
  const record = value as Record<string, unknown>;
  return {
    preference: isThemePreference(record.preference) ? record.preference
      : record.theme === "light" || record.theme === "dark" ? record.theme : DEFAULT_APPEARANCE.preference,
    studioPreference: record.studioPreference === "inherit" || isThemePreference(record.studioPreference)
      ? record.studioPreference : "inherit",
  };
}

export function parseAppearance(serialized: string | null): AppearancePreferences {
  try {
    const envelope: unknown = serialized ? JSON.parse(serialized) : null;
    return normalizeAppearance(envelope && typeof envelope === "object" && "state" in envelope ? envelope.state : null);
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function getScopedThemePreference(
  preferences: AppearancePreferences,
  scope: AppearanceScope,
): ThemePreference {
  return scope === "studio" && preferences.studioPreference !== "inherit"
    ? preferences.studioPreference
    : preferences.preference;
}

/** System appearance follows OS contrast first, then its light/dark preference. */
export function resolveDesignTheme(
  preferences: AppearancePreferences,
  scope: AppearanceScope,
  systemDark: boolean,
  systemContrast = false,
): DesignTheme {
  const preference = getScopedThemePreference(preferences, scope);
  if (preference !== "system") return preference;
  if (systemContrast) return "contrast";
  return systemDark ? "dark" : "light";
}

export function getThemePreset(id: DesignTheme) {
  return THEME_PRESETS.find((preset) => preset.id === id)
    ?? THEME_PRESETS.find((preset) => preset.id === DEFAULT_APPEARANCE.preference)
    ?? THEME_PRESETS[0];
}
