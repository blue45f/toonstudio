import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface WorkflowStageCsvRow {
  readonly id?: string;
  readonly href: string;
  readonly ko: { readonly title: string; readonly summary: string; readonly outputs: readonly string[] };
  readonly en: { readonly title: string; readonly summary: string; readonly outputs: readonly string[] };
}

export interface WorkflowHandoffCsvRow {
  readonly id: string;
  readonly ko: { readonly title: string; readonly detail: string };
  readonly en: { readonly title: string; readonly detail: string };
}

export function parseWorkflowQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildWebtoonWorkflowCsv(
  stages: readonly WorkflowStageCsvRow[],
  handoffs: readonly WorkflowHandoffCsvRow[],
  locale: string,
): string {
  const headers =
    locale === "en"
      ? ["Section", "Order / Role", "Title", "Summary / Detail", "Outputs / Path"]
      : ["구분", "순번·역할", "제목", "핵심 요약", "결과물·경로"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  stages.forEach((stage, idx) => {
    const copy = locale === "en" ? stage.en : stage.ko;
    rows.push([
      escapeCsvCell(locale === "en" ? "Production Stage" : "제작 단계"),
      escapeCsvCell(`Stage ${idx + 1}`),
      escapeCsvCell(copy.title),
      escapeCsvCell(copy.summary),
      escapeCsvCell(`${copy.outputs.join(" | ")} (${stage.href})`),
    ]);
  });

  for (const role of handoffs) {
    const copy = locale === "en" ? role.en : role.ko;
    rows.push([
      escapeCsvCell(locale === "en" ? "Role Handoff" : "역할 인수인계"),
      escapeCsvCell(role.id),
      escapeCsvCell(copy.title),
      escapeCsvCell(copy.detail),
      escapeCsvCell("/production"),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadWebtoonWorkflowCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
