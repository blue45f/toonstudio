import {
  downloadCsvFile,
  escapeCsvCell,
  serializeCsvRows,
  type CsvCellInput,
} from "@/shared/lib/csv";

/**
 * CSV 셀 수식 인젝션(`=`, `+`, `-`, `@`, `\t`, `\r`)을 방어하고 RFC-4180 규격으로 이스케이프한다.
 */
export function escapeProductionCsvCell(raw: CsvCellInput): string {
  return escapeCsvCell(raw);
}

/**
 * UTF-8 BOM을 포함한 CSV 문자열을 2D 행 배열에서 직렬화한다.
 */
export function serializeProductionCsvRows(
  rows: readonly (readonly CsvCellInput[])[],
): string {
  return serializeCsvRows(rows);
}

/**
 * 생성한 CSV 문자열을 브라우저에서 안전하게 다운로드한다.
 */
export function downloadProductionCsv(filename: string, csvContent: string): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10_000 });
}
