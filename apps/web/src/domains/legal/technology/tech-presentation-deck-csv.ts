import { pickDeckText, type TechDeckSlide } from "./tech-presentation-deck-data";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function parseInitialPptSlideIndex(raw: string | null, totalSlides: number): number {
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > totalSlides) return 0;
  return parsed - 1;
}

export function escapeTechPresentationDeckCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildTechPresentationDeckCsv(
  slides: readonly TechDeckSlide[],
  locale: "ko" | "en",
): string {
  const header =
    locale === "en"
      ? ["SlideNo", "SlideId", "Kicker", "Title", "CurrentScope", "TargetScope", "KeyMetrics", "DeepLink"]
      : ["슬라이드번호", "슬라이드ID", "영역", "제목", "현재구현", "향후목표", "핵심지표", "연결라우트"];

  const rows = slides.map((slide) => [
    String(slide.slideNumber),
    slide.id,
    pickDeckText(slide.kicker, locale),
    pickDeckText(slide.title, locale),
    pickDeckText(slide.implementationScope.current, locale),
    pickDeckText(slide.implementationScope.target, locale),
    slide.keyMetrics.map((m) => `${pickDeckText(m.label, locale)}: ${m.value}`).join(" | "),
    slide.deepLink.href,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeTechPresentationDeckCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadTechPresentationDeckCsv(
  slides: readonly TechDeckSlide[],
  locale: "ko" | "en",
  filename = "toonstudio-architecture-ppt-deck.csv",
): void {
  const csv = buildTechPresentationDeckCsv(slides, locale);
  downloadCsvFile(filename, csv);
}
