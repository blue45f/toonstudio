import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface IrPitchCapabilityCsvItem {
  readonly href: string;
  readonly stats: readonly { readonly ko: string; readonly en: string }[];
  readonly ko: { readonly title: string };
  readonly en: { readonly title: string };
}

export interface IrPitchBusinessModelCsvItem {
  readonly ko: { readonly tier: string; readonly body: string };
  readonly en: { readonly tier: string; readonly body: string };
}

export interface IrPitchValidationGoalCsvItem {
  readonly value: string;
  readonly ko: string;
  readonly en: string;
}

export function escapeIrPitchCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function parseIrPresentSceneParam(
  search: string,
  sceneCount: number,
): number {
  const raw = new URLSearchParams(search).get("presentScene");
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 0;
  return Math.max(0, Math.min(sceneCount - 1, parsed - 1));
}

export function buildIrPitchSummaryCsv(
  capabilities: readonly IrPitchCapabilityCsvItem[],
  models: readonly IrPitchBusinessModelCsvItem[],
  goals: readonly IrPitchValidationGoalCsvItem[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["구분", "항목명", "핵심지표또는수치", "설명또는경로"]
    : ["Section", "Item", "Metric or Value", "Detail or Route"];

  const capRows = capabilities.map((cap) => [
    isKo ? "제품역량" : "Capability",
    isKo ? cap.ko.title : cap.en.title,
    cap.stats.map((s) => (isKo ? s.ko : s.en)).join(" / "),
    cap.href,
  ]);

  const modelRows = models.map((m) => [
    isKo ? "수익모델" : "Business Model",
    isKo ? m.ko.tier : m.en.tier,
    isKo ? "단계별설계" : "Staged model",
    isKo ? m.ko.body : m.en.body,
  ]);

  const goalRows = goals.map((g) => [
    isKo ? "검증목표" : "Validation Goal",
    isKo ? g.ko : g.en,
    g.value,
    isKo ? "목표치(실적아님)" : "Target (not traction)",
  ]);

  const lines = [header, ...capRows, ...modelRows, ...goalRows].map((cols) =>
    cols.map(escapeIrPitchCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadIrPitchCsv(
  filename: string,
  csvContent: string,
): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
