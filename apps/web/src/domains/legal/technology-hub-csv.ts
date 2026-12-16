import type { EngineeringStatus } from "./technology/engineering-story-content";
import type { EngineeringPageEntry } from "./technology/engineering-tech-pages";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface TechnologyHubChapterCsvRow {
  readonly id: string;
  readonly order?: number;
  readonly status: string;
  readonly title: { readonly ko: string; readonly en: string };
  readonly readingMinutes?: number;
}

const VALID_STATUSES: readonly ("all" | EngineeringStatus)[] = [
  "all",
  "live",
  "configured",
  "experimental",
  "documented",
];

export function parseTechHubStatusParam(raw: string | null): "all" | EngineeringStatus {
  if (raw && (VALID_STATUSES as readonly string[]).includes(raw)) {
    return raw as "all" | EngineeringStatus;
  }
  return "all";
}

export function buildTechnologyHubCsv(
  pathPages: readonly EngineeringPageEntry[],
  chapters: readonly TechnologyHubChapterCsvRow[],
  locale: string,
): string {
  const headers =
    locale === "en"
      ? ["Section", "ID", "Title", "Status / Step", "Minutes", "Path"]
      : ["구분", "식별자", "제목", "상태·단계", "소요 분", "이동 경로"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const page of pathPages) {
    rows.push([
      escapeCsvCell(locale === "en" ? "Talk Path" : "발표 동선"),
      escapeCsvCell(page.id),
      escapeCsvCell(locale === "en" ? page.label.en : page.label.ko),
      escapeCsvCell(page.step ?? ""),
      escapeCsvCell(page.readingMinutes ?? page.talkMinutes ?? 0),
      escapeCsvCell(page.href),
    ]);
  }

  for (const chapter of chapters) {
    rows.push([
      escapeCsvCell(locale === "en" ? "Engineering Chapter" : "기술 챕터"),
      escapeCsvCell(chapter.id),
      escapeCsvCell(locale === "en" ? chapter.title.en : chapter.title.ko),
      escapeCsvCell(chapter.status),
      escapeCsvCell(chapter.readingMinutes ?? ""),
      escapeCsvCell(`/about/technology/story#${chapter.id}`),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadTechnologyHubCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
