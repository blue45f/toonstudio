import type { AssetHubView } from "./studio-asset-hub-view";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface AssetHubCsvRow {
  readonly view: AssetHubView;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly href: string;
  readonly active: boolean;
}

export function escapeStudioAssetHubCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function buildStudioAssetHubViewsCsv(
  rows: readonly AssetHubCsvRow[],
  projectId: string | null,
): string {
  const header = ["화면ID", "화면명(KO)", "화면명(EN)", "현재선택", "연결프로젝트", "이동경로"];
  const dataRows = rows.map((row) => [
    row.view,
    row.labelKo,
    row.labelEn,
    row.active ? "선택됨" : "대기",
    projectId ?? "미지정",
    row.href,
  ]);
  const lines = [header, ...dataRows].map((cols) =>
    cols.map(escapeStudioAssetHubCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadStudioAssetHubCsv(filename: string, csvContent: string): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
