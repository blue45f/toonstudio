import {
  THREE_D_BENCHMARK_AXES,
  THREE_D_BENCHMARK_SERVICES,
  type ThreeDBenchmarkLocale,
  type ThreeDServiceProfile,
} from "@/domains/marketing/public/three-d-competitor-benchmark";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeThreeDBenchmarkCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

function averageScore(service: ThreeDServiceProfile): number {
  const sum = THREE_D_BENCHMARK_AXES.reduce<number>(
    (acc, axis) => acc + service.axes[axis.id].score,
    0,
  );
  return Math.round((sum / THREE_D_BENCHMARK_AXES.length) * 10) / 10;
}

export function buildThreeDToolsBenchmarkCsv(
  locale: ThreeDBenchmarkLocale,
  services: readonly ThreeDServiceProfile[] = THREE_D_BENCHMARK_SERVICES,
): string {
  const header = [
    locale === "en" ? "ServiceId" : "서비스ID",
    locale === "en" ? "Service" : "서비스명",
    locale === "en" ? "Category" : "분류",
    locale === "en" ? "AvgScore" : "평균지수",
    locale === "en" ? "Role" : "역할",
    locale === "en" ? "Pricing" : "과금구조",
    locale === "en" ? "Platforms" : "지원환경",
    locale === "en" ? "OfficialUrl" : "공식주소",
  ];

  const rows = services.map((svc) => [
    svc.id,
    svc.name,
    svc.category,
    String(averageScore(svc)),
    locale === "en" ? svc.role.en : svc.role.ko,
    locale === "en" ? svc.pricingModel.en : svc.pricingModel.ko,
    locale === "en" ? svc.platforms.en : svc.platforms.ko,
    svc.officialUrl,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeThreeDBenchmarkCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadThreeDToolsBenchmarkCsv(
  locale: ThreeDBenchmarkLocale,
  filename = "toonstudio-3d-tools-benchmark.csv",
): void {
  const csv = buildThreeDToolsBenchmarkCsv(locale);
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
