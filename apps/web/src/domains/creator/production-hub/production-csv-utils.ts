import {
  downloadCsvFile,
  escapeCsvCell,
  serializeCsvRows,
  type CsvCellInput,
} from "@/shared/lib/csv";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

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
 * production-hub의 모든 CSV 내려받기가 이 함수를 거치므로, 성공·실패 안내는
 * 여기서 한 번만 붙인다. 다운로드 환경이 없거나(문서·object URL 부재)
 * 브라우저가 던지면 실패 토스트를 띄우고 false를 돌려준다.
 */
export function downloadProductionCsv(filename: string, csvContent: string): boolean {
  try {
    if (
      typeof document === "undefined"
      || typeof URL === "undefined"
      || typeof URL.createObjectURL !== "function"
    ) {
      throw new Error("csv-download-unavailable");
    }
    downloadCsvFile(filename, csvContent, { revokeDelayMs: 10_000 });
  } catch {
    toast(
      translateBilingualPair(
        "creator.production.csv",
        "CSV 파일을 내려받지 못했어요. 다시 시도해 주세요.",
        "Could not download the CSV file. Try again.",
      ),
      { tone: "error" },
    );
    return false;
  }
  toast(
    translateBilingualPair(
      "creator.production.csv",
      "CSV 내려받기를 시작했어요.",
      "CSV download started.",
    ),
    { tone: "success" },
  );
  return true;
}
