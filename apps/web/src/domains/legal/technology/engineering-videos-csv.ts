import type { LocalizedText } from "./engineering-story-content";

export interface VideoStoryboardScene {
  readonly id: string;
  readonly time: string;
  readonly title: LocalizedText;
  readonly body: LocalizedText;
  readonly points: readonly string[];
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringVideosCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringVideosStoryboardCsv(
  scenes: readonly VideoStoryboardScene[],
  locale: "ko" | "en",
): string {
  const header =
    locale === "en"
      ? ["Order", "SceneId", "Timecode", "Title", "Description", "KeyPoints"]
      : ["순번", "장면ID", "타임코드", "장면제목", "장면설명", "핵심요점"];

  const rows = scenes.map((scene, idx) => [
    String(idx + 1),
    scene.id,
    scene.time,
    locale === "en" ? scene.title.en : scene.title.ko,
    locale === "en" ? scene.body.en : scene.body.ko,
    scene.points.join(" | "),
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringVideosCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringVideosCsv(
  scenes: readonly VideoStoryboardScene[],
  locale: "ko" | "en",
  filename = "toonstudio-engineering-film-storyboard.csv",
): void {
  const csv = buildEngineeringVideosStoryboardCsv(scenes, locale);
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
