import {
  pickBenchmarkText,
  type BenchmarkDataset,
  type BenchmarkLocale,
  type BenchmarkRow,
  type BenchmarkToolProfile,
} from "./benchmark-types";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function parseBenchmarkLevelFilter(raw: string | null): "all" | "full" | "watch" {
  if (raw === "full" || raw === "watch") return raw;
  return "all";
}

export function escapeBenchmarkDetailCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildBenchmarkDetailCsv(
  rows: readonly BenchmarkRow[],
  tools: readonly BenchmarkToolProfile[],
  locale: BenchmarkLocale,
): string {
  const header = [
    locale === "en" ? "RowId" : "항목ID",
    locale === "en" ? "SubGroup" : "세부분류",
    locale === "en" ? "Criterion" : "비교항목",
    locale === "en" ? "Maturity" : "구현단계",
    ...tools.map((tool) => tool.shortName),
    locale === "en" ? "HonestLimit" : "정직한한계",
  ];

  const dataRows = rows.map((row) => [
    row.id,
    row.subGroupId,
    pickBenchmarkText(row.title, locale),
    row.toonstudioMaturity,
    ...tools.map((tool) => {
      const cell = row.cells[tool.id];
      return cell ? `[${cell.level}] ${pickBenchmarkText(cell.summary, locale)}` : "";
    }),
    pickBenchmarkText(row.honestLimit, locale),
  ]);

  const lines = [header, ...dataRows].map((cols) =>
    cols.map((cell) => escapeBenchmarkDetailCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadBenchmarkDetailCsv(
  dataset: BenchmarkDataset,
  rows: readonly BenchmarkRow[],
  tools: readonly BenchmarkToolProfile[],
  locale: BenchmarkLocale,
): void {
  const csv = buildBenchmarkDetailCsv(rows, tools, locale);
  downloadCsvFile(`toonstudio-benchmark-${dataset.id}.csv`, csv);
}
