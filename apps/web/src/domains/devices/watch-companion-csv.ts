import type { WatchCutProgress, WatchQuickNote } from "./watch-quick-notes-store";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type WatchPanelId = "quick-note" | "focus-timer" | "studio-status";
export type WatchBezelShape = "rounded-square" | "circular";

export function escapeWatchCompanionCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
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
): string {
  const lines = [
    ["구분", "항목", "내용", "적은 시각"],
    ["컷", "완성/목표", `${cutProgress.completedCuts}/${cutProgress.targetCuts}`, ""],
    ...notes.map((note) => ["메모", note.tag, note.text, note.createdAt]),
  ].map((cols) =>
    cols.map(escapeWatchCompanionCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadWatchCompanionCsv(filename: string, csvContent: string): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
