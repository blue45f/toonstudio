import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

export const bi = <T,>(ko: T, en: T): T =>
  translateBilingualValueForActiveLocale("StudioCuttoonEditorHost", ko, en);
