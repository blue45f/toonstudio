import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

const COPY = [
  ["launcher", "AI 선화·그림자", "AI line art and shadows"],
  ["openLineart", "AI 선따기 열기", "Open AI line art"],
  ["openShadow", "AI 그림자 열기", "Open AI shadows"],
  ["opening", "입력 범위를 선택할 AI 선화·그림자 도구를 열고 있어요.", "Opening AI line art and shadows so you can choose the input scope."],
  ["routeUnavailable", "속성 패널에서 AI 선화·그림자를 열어 주세요.", "Open AI line art and shadows in the Properties panel."],
] as const;
for (const [locale, index] of [["ko", 1], ["en", 2]] as const) {
  registerI18nLocaleEntries(locale, Object.fromEntries(COPY.map((row) => ["studio.aiDrawingLayer." + row[0], row[index]])));
}
