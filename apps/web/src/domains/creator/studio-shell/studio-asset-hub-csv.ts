import type { AssetHubView } from "./studio-asset-hub-view";

export interface AssetHubCsvRow {
  readonly view: AssetHubView;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly href: string;
  readonly active: boolean;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeStudioAssetHubCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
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
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
