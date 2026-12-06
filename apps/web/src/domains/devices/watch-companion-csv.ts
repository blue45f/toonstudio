import {
  formatWatchTimer,
  type WatchCutProgress,
  type WatchQuickNote,
} from "./watch-quick-notes-store";

export type WatchPanelId = "quick-note" | "focus-timer" | "studio-status";
export type WatchBezelShape = "rounded-square" | "circular";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeWatchCompanionCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseWatchBezelParam(raw: string | null): WatchBezelShape {
  if (raw === "circular") return "circular";
  return "rounded-square";
}

export function parseWatchPanelParam(raw: string | null): WatchPanelId {
  if (raw === "focus-timer" || raw === "studio-status") return raw;
  return "quick-note";
}

export function readWatchCompanionUrlState(search: string): {
  readonly bezel: WatchBezelShape;
  readonly panel: WatchPanelId;
} {
  const params = new URLSearchParams(search);
  return {
    bezel: parseWatchBezelParam(params.get("bezel")),
    panel: parseWatchPanelParam(params.get("panel")),
  };
}

export function syncWatchCompanionUrlState(next: {
  readonly bezel: WatchBezelShape;
  readonly panel: WatchPanelId;
}): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  if (next.bezel === "rounded-square") params.delete("bezel");
  else params.set("bezel", next.bezel);
  if (next.panel === "quick-note") params.delete("panel");
  else params.set("panel", next.panel);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return `${window.location.origin}${nextUrl}`;
}

export function buildWatchCompanionCsv(
  notes: readonly WatchQuickNote[],
  cutProgress: WatchCutProgress,
  timerSeconds: number,
): string {
  const header = ["구분", "태그또는항목", "메모또는수치", "마감라벨", "남은타이머"];
  const timerLabel = formatWatchTimer(timerSeconds);
  const progressRow = [
    "마감진행률",
    "완료컷",
    `${cutProgress.completedCuts}/${cutProgress.targetCuts}`,
    cutProgress.deadlineLabel,
    timerLabel,
  ];
  const noteRows = notes.map((note) => [
    "장면메모",
    note.tag,
    note.text,
    cutProgress.deadlineLabel,
    timerLabel,
  ]);
  const lines = [header, progressRow, ...noteRows].map((cols) =>
    cols.map(escapeWatchCompanionCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadWatchCompanionCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
