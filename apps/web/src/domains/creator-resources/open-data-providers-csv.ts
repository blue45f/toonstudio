export type OpenDataAccessFilter = "all" | "keyless" | "keyed";

export interface OpenDataProviderCatalogRow {
  readonly providerId: string;
  readonly providerLabel: string;
  readonly workflow: string;
  readonly keyless: boolean;
  readonly rightsTier: string;
  readonly commercialFastTrack: boolean;
  readonly rightsBadge: string;
  readonly tagline: string;
  readonly searchPath: string;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeOpenDataCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseOpenDataAccessFilter(raw: string | null): OpenDataAccessFilter {
  if (raw === "keyless" || raw === "keyed") {
    return raw;
  }
  return "all";
}

export function matchesOpenDataAccessFilter(
  isKeyless: boolean,
  accessFilter: OpenDataAccessFilter,
): boolean {
  if (accessFilter === "keyless") return isKeyless;
  if (accessFilter === "keyed") return !isKeyless;
  return true;
}

export function buildOpenDataProvidersCsv(rows: readonly OpenDataProviderCatalogRow[]): string {
  const header = [
    "제공처ID",
    "제공처명",
    "창작활용",
    "접근방식",
    "권리등급",
    "상업빠른트랙",
    "권리배지",
    "한줄소개",
    "검색경로",
  ];
  const dataRows = rows.map((row) => [
    row.providerId,
    row.providerLabel,
    row.workflow,
    row.keyless ? "가입·키 없음" : "무료 서버 키 필요",
    row.rightsTier,
    row.commercialFastTrack ? "허용" : "원문확인",
    row.rightsBadge,
    row.tagline,
    row.searchPath,
  ]);
  const lines = [header, ...dataRows].map((cols) => cols.map(escapeOpenDataCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
