export interface IrPresentSceneRow {
  readonly index: number;
  readonly title: string;
  readonly kicker: string | null;
  readonly audio: string;
  readonly dwell: number;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeIrPresentCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseInitialIrSceneIndex(
  search: string,
  hash: string,
  total: number,
): number {
  const sceneParam = new URLSearchParams(search).get("scene");
  if (sceneParam) {
    const n = Number.parseInt(sceneParam, 10);
    if (Number.isFinite(n) && n >= 1) {
      return Math.max(0, Math.min(total - 1, n - 1));
    }
  }
  const match = (hash || "").match(/s=(\d+)/);
  if (match) {
    return Math.max(0, Math.min(total - 1, Number.parseInt(match[1] ?? "1", 10) - 1));
  }
  return 0;
}

export function filterIrPresentScenes(
  scenes: readonly IrPresentSceneRow[],
  query: string,
): IrPresentSceneRow[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...scenes];
  return scenes.filter(
    (scene) =>
      scene.title.toLowerCase().includes(normalized) ||
      (scene.kicker ?? "").toLowerCase().includes(normalized) ||
      String(scene.index + 1) === normalized,
  );
}

export function buildIrPresentCueSheetCsv(
  scenes: readonly IrPresentSceneRow[],
): string {
  const header = ["씬번호", "씬제목", "보조표제", "오디오파일", "권장체류초", "딥링크해시"];
  const rows = scenes.map((scene) => [
    String(scene.index + 1).padStart(2, "0"),
    scene.title,
    scene.kicker ?? "",
    scene.audio,
    String(scene.dwell),
    `#s=${scene.index + 1}`,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeIrPresentCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadIrPresentCsv(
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
