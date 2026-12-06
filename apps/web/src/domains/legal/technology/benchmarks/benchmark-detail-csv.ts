import {
  pickBenchmarkText,
  type BenchmarkDataset,
  type BenchmarkLocale,
  type BenchmarkRow,
  type BenchmarkToolProfile,
} from "./benchmark-types";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function parseBenchmarkLevelFilter(raw: string | null): "all" | "full" | "watch" {
  if (raw === "full" || raw === "watch") return raw;
  return "all";
}

export function escapeBenchmarkDetailCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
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
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `toonstudio-benchmark-${dataset.id}.csv`;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
