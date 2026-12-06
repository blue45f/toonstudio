export type EducationInstitutionKind = "all" | "university" | "academy" | "public" | "online";

export interface EducationCsvRow {
  readonly id: string;
  readonly name: string;
  readonly kind: Exclude<EducationInstitutionKind, "all">;
  readonly region: string;
  readonly focus: readonly string[];
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly verifiedAt: string;
  readonly currentProgram?: string;
}

const VALID_KINDS: ReadonlySet<EducationInstitutionKind> = new Set([
  "all",
  "university",
  "academy",
  "public",
  "online",
]);

export function parseEducationKindParam(raw: string | null): EducationInstitutionKind {
  if (raw && VALID_KINDS.has(raw as EducationInstitutionKind)) {
    return raw as EducationInstitutionKind;
  }
  return "all";
}

export function escapeEducationCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 공식 출처 확인일을 포함한 웹툰 교육기관 비교 디렉터리를 UTF-8 BOM CSV로 내보낸다. */
export function buildEducationDirectoryCsv(items: readonly EducationCsvRow[]): string {
  const rows: string[][] = [
    ["id", "name", "kind", "region", "focus", "currentProgram", "verifiedAt", "sourceLabel", "sourceUrl"],
  ];
  for (const item of items) {
    rows.push([
      item.id,
      item.name,
      item.kind,
      item.region,
      item.focus.join(" | "),
      item.currentProgram ?? "",
      item.verifiedAt,
      item.sourceLabel,
      item.sourceUrl,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeEducationCsvCell).join(",")).join("\r\n")}`;
}
