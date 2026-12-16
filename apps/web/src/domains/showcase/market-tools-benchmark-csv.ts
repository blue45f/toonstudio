import {
  MARKET_BENCHMARK_DATASET,
  computeDomainServiceAverage,
  pickDomainText,
  pickServiceName,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeMarketBenchmarkCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildMarketToolsBenchmarkCsv(
  locale: DomainBenchmarkLocale,
  dataset: DomainBenchmarkDataset = MARKET_BENCHMARK_DATASET,
): string {
  const header = [
    locale === "en" ? "ServiceId" : "서비스ID",
    locale === "en" ? "Service" : "서비스명",
    locale === "en" ? "Role" : "역할구분",
    locale === "en" ? "AvgScore" : "평균지수",
    locale === "en" ? "Pricing" : "과금구조",
    locale === "en" ? "Platform" : "실행환경",
    locale === "en" ? "OfficialUrl" : "공식주소",
  ];

  const rows = dataset.services.map((svc) => [
    svc.id,
    pickServiceName(svc, locale),
    pickDomainText(svc.roleBadge, locale),
    String(computeDomainServiceAverage(svc, dataset.axes)),
    pickDomainText(svc.pricing, locale),
    pickDomainText(svc.platform, locale),
    svc.officialUrl,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeMarketBenchmarkCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMarketToolsBenchmarkCsv(
  locale: DomainBenchmarkLocale,
  filename = "toonstudio-market-tools-benchmark.csv",
): void {
  const csv = buildMarketToolsBenchmarkCsv(locale);
  downloadCsvFile(filename, csv);
}
