import type { LocalizedText } from "./engineering-story-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface VideoStoryboardScene {
  readonly id: string;
  readonly time: string;
  readonly title: LocalizedText;
  readonly body: LocalizedText;
  readonly points: readonly string[];
}

export function escapeEngineeringVideosCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringVideosStoryboardCsv(
  scenes: readonly VideoStoryboardScene[],
  locale: string,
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
  locale: string,
  filename = "toonstudio-engineering-film-storyboard.csv",
): void {
  const csv = buildEngineeringVideosStoryboardCsv(scenes, locale);
  downloadCsvFile(filename, csv);
}
