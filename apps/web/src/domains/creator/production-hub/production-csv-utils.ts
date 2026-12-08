const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * CSV 셀 수식 인젝션(`=`, `+`, `-`, `@`, `\t`, `\r`)을 방어하고 RFC-4180 규격으로 이스케이프한다.
 */
export function escapeProductionCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * UTF-8 BOM을 포함한 CSV 문자열을 2D 행 배열에서 직렬화한다.
 */
export function serializeProductionCsvRows(
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  const lines = rows.map((cols) => cols.map(escapeProductionCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

/**
 * 생성한 CSV 문자열을 브라우저에서 안전하게 다운로드한다.
 */
export function downloadProductionCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
