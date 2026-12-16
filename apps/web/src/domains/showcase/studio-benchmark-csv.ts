import {
  BENCHMARK_AXES,
  BENCHMARK_PERSONAS,
  BENCHMARK_STATUS_META,
  type BENCHMARK_TOOLS,
  type BenchmarkAxisId,
  type BenchmarkPersonaId,
  type BilingualText,
} from "./competitor-benchmark-data";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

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
  const rows: string[][] = [[...baseHeaders, ...toolHeaders].map((header) => escapeCsvCell(header))];

  for (const axis of axes) {
    const toolCells = tools.map((tool) => {
      const cell = axis.cells[tool.id];
      const statusLabel = pickLocale(BENCHMARK_STATUS_META[cell.status].label, locale);
      const badgeLabel = pickLocale(cell.badge, locale);
      return escapeCsvCell(`${statusLabel}: ${badgeLabel}`);
    });
    rows.push([
      escapeCsvCell(axis.order),
      escapeCsvCell(axis.id),
      escapeCsvCell(pickLocale(axis.title, locale)),
      ...toolCells,
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadStudioBenchmarkCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
