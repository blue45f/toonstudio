import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export function loraText(ko: string, en: string): string {
  return translateBilingualPair("studio.lora.jobs", ko, en);
}
