import {
  BENCHMARK_AXES,
  BENCHMARK_PERSONAS,
  BENCHMARK_STATUS_META,
  type BENCHMARK_TOOLS,
  type BenchmarkAxisId,
  type BenchmarkPersonaId,
  type BilingualText,
} from "./competitor-benchmark-data";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function pickLocale(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}

export function parseStudioBenchmarkPersonaParam(raw: string | null): BenchmarkPersonaId {
  if (!raw || raw === "all") return "all";
  return BENCHMARK_PERSONAS.some((persona) => persona.id === raw)
    ? (raw as BenchmarkPersonaId)
    : "all";
}

export function parseStudioBenchmarkAxisParam(raw: string | null): BenchmarkAxisId {
  const fallback: BenchmarkAxisId = "install-device";
  if (!raw) return fallback;
  return BENCHMARK_AXES.some((axis) => axis.id === raw) ? (raw as BenchmarkAxisId) : fallback;
}

export function buildStudioBenchmarkMatrixCsv(
  axes: typeof BENCHMARK_AXES,
  tools: typeof BENCHMARK_TOOLS,
  locale: "ko" | "en",
): string {
  const baseHeaders =
    locale === "en" ? ["Order", "Axis ID", "Axis"] : ["순번", "비교축 ID", "비교축"];
  const toolHeaders = tools.map((tool) => tool.name);
  const rows: string[][] = [[...baseHeaders, ...toolHeaders].map((header) => sanitizeCsvCell(header))];

  for (const axis of axes) {
    const toolCells = tools.map((tool) => {
      const cell = axis.cells[tool.id];
      const statusLabel = pickLocale(BENCHMARK_STATUS_META[cell.status].label, locale);
      const badgeLabel = pickLocale(cell.badge, locale);
      return sanitizeCsvCell(`${statusLabel}: ${badgeLabel}`);
    });
    rows.push([
      sanitizeCsvCell(axis.order),
      sanitizeCsvCell(axis.id),
      sanitizeCsvCell(pickLocale(axis.title, locale)),
      ...toolCells,
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadStudioBenchmarkCsv(filename: string, csvContent: string): void {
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
