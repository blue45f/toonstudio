import {
  VIRTUAL_OFFICE_BENCHMARK_DATASET,
  computeDomainServiceAverage,
  pickDomainText,
  pickServiceName,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeVirtualOfficeBenchmarkCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildVirtualOfficeBenchmarkCsv(
  locale: DomainBenchmarkLocale,
  dataset: DomainBenchmarkDataset = VIRTUAL_OFFICE_BENCHMARK_DATASET,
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
    cols.map((cell) => escapeVirtualOfficeBenchmarkCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadVirtualOfficeBenchmarkCsv(
  locale: DomainBenchmarkLocale,
  filename = "toonstudio-virtual-office-benchmark.csv",
): void {
  const csv = buildVirtualOfficeBenchmarkCsv(locale);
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
