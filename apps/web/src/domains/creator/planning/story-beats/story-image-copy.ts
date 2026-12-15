import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export const storyImageText = (ko: string, en: string): string =>
  translateBilingualPair("studio.story.images", ko, en);
