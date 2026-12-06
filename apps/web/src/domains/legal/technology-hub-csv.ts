import type { EngineeringStatus } from "./technology/engineering-story-content";
import type { EngineeringPageEntry } from "./technology/engineering-tech-pages";

export interface TechnologyHubChapterCsvRow {
  readonly id: string;
  readonly order?: number;
  readonly status: string;
  readonly title: { readonly ko: string; readonly en: string };
  readonly readingMinutes?: number;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

const VALID_STATUSES: readonly ("all" | EngineeringStatus)[] = [
  "all",
  "live",
  "configured",
  "experimental",
  "documented",
];

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const page of pathPages) {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Talk Path" : "발표 동선"),
      sanitizeCsvCell(page.id),
      sanitizeCsvCell(locale === "en" ? page.label.en : page.label.ko),
      sanitizeCsvCell(page.step ?? ""),
      sanitizeCsvCell(page.readingMinutes ?? page.talkMinutes ?? 0),
      sanitizeCsvCell(page.href),
    ]);
  }

  for (const chapter of chapters) {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Engineering Chapter" : "기술 챕터"),
      sanitizeCsvCell(chapter.id),
      sanitizeCsvCell(locale === "en" ? chapter.title.en : chapter.title.ko),
      sanitizeCsvCell(chapter.status),
      sanitizeCsvCell(chapter.readingMinutes ?? ""),
      sanitizeCsvCell(`/about/technology/story#${chapter.id}`),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadTechnologyHubCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
