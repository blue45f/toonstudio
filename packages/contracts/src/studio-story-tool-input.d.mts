export type StoryToolLanguageId = "en" | "vi" | "ko" | "zh" | "ja" | "pt" | "es" | "fr" | "de" | "ru" | "id" | "it" | "tr" | "pl" | "nl" | "th" | "zh-Hant";
export interface StoryToolLanguage {
  readonly id: StoryToolLanguageId;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly nativeName: string;
}
export const STORY_TOOL_LANGUAGES: readonly StoryToolLanguage[];
export interface NormalizedStoryToolInput {
  readonly presetId: string;
  readonly language: StoryToolLanguageId;
  readonly values: Readonly<Record<string, string>>;
}
export interface StoryToolInputIssue {
  readonly code: "unknown_preset" | "unknown_language" | "unknown_field" | "invalid_input" | "invalid_value" | "required" | "too_long";
  readonly fieldId: string | null;
  readonly messageKo: string;
  readonly messageEn: string;
}
export type StoryToolInputResult =
  | { readonly ok: true; readonly value: NormalizedStoryToolInput }
  | { readonly ok: false; readonly issues: readonly StoryToolInputIssue[] };
export function normalizeStoryToolInput(presetId: unknown, input: unknown): StoryToolInputResult;
