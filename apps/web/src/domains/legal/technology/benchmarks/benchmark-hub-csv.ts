import { CREATOR_BENCHMARK_ROLES, type CreatorBenchmarkRoleId } from "./benchmark-hub-roles-data";
import {
  pickBenchmarkText,
  summarizeToolSupport,
  type BenchmarkDataset,
  type BenchmarkLocale,
} from "./benchmark-types";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;
const ROLE_SET = new Set<string>(CREATOR_BENCHMARK_ROLES.map((r) => r.id));

export function parseBenchmarkRoleParam(raw: string | null): CreatorBenchmarkRoleId {
  if (raw && ROLE_SET.has(raw)) return raw as CreatorBenchmarkRoleId;
  return "all";
}

export function escapeBenchmarkHubCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildBenchmarkHubSummaryCsv(
  datasets: readonly BenchmarkDataset[],
  locale: BenchmarkLocale,
): string {
  const header =
    locale === "en"
      ? ["SuiteId", "RoutePath", "Title", "CriteriaCount", "ToolsCount", "FullSupport", "PartialSupport"]
      : ["영역ID", "라우트", "제목", "항목수", "비교도구수", "완전지원", "부분지원"];

  const rows = datasets.map((ds) => {
    const summary = summarizeToolSupport(ds.rows, "toonstudio");
    return [
      ds.id,
      ds.path,
      pickBenchmarkText(ds.title, locale),
      String(ds.rows.length),
      String(ds.tools.length),
      String(summary.full),
      String(summary.partial),
    ];
  });

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeBenchmarkHubCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadBenchmarkHubCsv(
  datasets: readonly BenchmarkDataset[],
  locale: BenchmarkLocale,
  filename = "toonstudio-benchmark-hub-summary.csv",
): void {
  const csv = buildBenchmarkHubSummaryCsv(datasets, locale);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
