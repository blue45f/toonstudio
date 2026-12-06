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

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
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
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  stages.forEach((stage, idx) => {
    const copy = locale === "en" ? stage.en : stage.ko;
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Production Stage" : "제작 단계"),
      sanitizeCsvCell(`Stage ${idx + 1}`),
      sanitizeCsvCell(copy.title),
      sanitizeCsvCell(copy.summary),
      sanitizeCsvCell(`${copy.outputs.join(" | ")} (${stage.href})`),
    ]);
  });

  for (const role of handoffs) {
    const copy = locale === "en" ? role.en : role.ko;
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Role Handoff" : "역할 인수인계"),
      sanitizeCsvCell(role.id),
      sanitizeCsvCell(copy.title),
      sanitizeCsvCell(copy.detail),
      sanitizeCsvCell("/production"),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadWebtoonWorkflowCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
