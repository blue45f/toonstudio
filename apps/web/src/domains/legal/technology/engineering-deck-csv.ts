import type { DeckSlide } from "./engineering-deck-model";
import type { DeckTrack } from "./engineering-deck-state";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringDeckCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringDeckCueSheetCsv(
  slides: readonly DeckSlide[],
  track: DeckTrack,
  locale: "ko" | "en",
): string {
  const header =
    locale === "en"
      ? ["Order", "Track", "SlideId", "Section", "Layout", "Title", "Lead", "PlannedSeconds", "StartSeconds", "ChapterId"]
      : ["순번", "트랙", "슬라이드ID", "구간", "레이아웃", "제목", "핵심메시지", "계획시간(초)", "시작시각(초)", "연결챕터"];

  const rows = slides.map((slide, idx) => [
    String(idx + 1),
    track,
    slide.id,
    slide.sectionId,
    slide.layout,
    slide.title,
    slide.lead,
    String(slide.plannedSeconds),
    String(slide.plannedStartSeconds),
    slide.chapterId ?? "",
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringDeckCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringDeckCsv(
  slides: readonly DeckSlide[],
  track: DeckTrack,
  locale: "ko" | "en",
  filename = `toonstudio-${track}-cue-sheet.csv`,
): void {
  const csv = buildEngineeringDeckCueSheetCsv(slides, track, locale);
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
