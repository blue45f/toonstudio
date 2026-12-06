import { pickDeckText, type TechDeckSlide } from "./tech-presentation-deck-data";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function parseInitialPptSlideIndex(raw: string | null, totalSlides: number): number {
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > totalSlides) return 0;
  return parsed - 1;
}

export function escapeTechPresentationDeckCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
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
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
