import type { PlanSection } from "./business-plan-data";

export type BusinessPlanSectionFilter =
  | "all"
  | "q1"
  | "why-webtoon"
  | "q2"
  | "q3"
  | "q4"
  | "appendix";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeBusinessPlanCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseBusinessPlanSectionParam(
  raw: string | null,
): BusinessPlanSectionFilter {
  if (
    raw === "q1" ||
    raw === "why-webtoon" ||
    raw === "q2" ||
    raw === "q3" ||
    raw === "q4" ||
    raw === "appendix"
  ) {
    return raw;
  }
  return "all";
}

export function readWindowBusinessPlanSection(): BusinessPlanSectionFilter {
  if (typeof window === "undefined") return "all";
  return parseBusinessPlanSectionParam(
    new URLSearchParams(window.location.search).get("section"),
  );
}

export function writeWindowBusinessPlanSection(
  nextSection: BusinessPlanSectionFilter,
): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  if (nextSection === "all") params.delete("section");
  else params.set("section", nextSection);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  try {
    window.history.replaceState(null, "", nextUrl);
  } catch {
    // ignore history errors in sandboxed contexts
  }
  return `${window.location.origin}${nextUrl}`;
}

export function filterBusinessPlanSections(
  sections: readonly PlanSection[],
  filterId: BusinessPlanSectionFilter,
): readonly PlanSection[] {
  if (filterId === "all") return sections;
  return sections.filter((section) => section.id === filterId);
}

export function buildBusinessPlanTablesCsv(
  sections: readonly PlanSection[],
): string {
  const header = ["문항ID", "문항명", "표제목", "열1", "열2", "열3이후"];
  const rows: string[][] = [];

  for (const section of sections) {
    if (section.tables.length === 0) {
      rows.push([section.id, section.eyebrow, "(본문문항)", section.title, section.lead, ""]);
      continue;
    }
    for (const table of section.tables) {
      for (const row of table.rows) {
        rows.push([
          section.id,
          section.eyebrow,
          table.caption,
          row[0] ?? "",
          row[1] ?? "",
          row.slice(2).join(" | "),
        ]);
      }
    }
  }

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeBusinessPlanCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadBusinessPlanCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
