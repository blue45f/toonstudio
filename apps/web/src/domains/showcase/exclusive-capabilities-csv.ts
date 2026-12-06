import {
  ECOSYSTEM_STATUS_LABELS,
  type ToonStudioDeliveryStatus,
} from "./ecosystem-benchmark-data";
import {
  EXCLUSIVE_DOMAIN_TABS,
  type ExclusiveCapabilityDomainId,
  type ExclusiveCapabilityItem,
} from "./exclusive-capabilities-data";

export type ExclusiveStatusFilter = "all" | ToonStudioDeliveryStatus;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeExclusiveCapabilitiesCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseExclusiveDomainParam(
  raw: string | null,
): ExclusiveCapabilityDomainId {
  if (raw && EXCLUSIVE_DOMAIN_TABS.some((tab) => tab.id === raw)) {
    return raw as ExclusiveCapabilityDomainId;
  }
  return "all";
}

export function parseExclusiveStatusParam(
  raw: string | null,
): ExclusiveStatusFilter {
  if (raw === "current" || raw === "in-progress" || raw === "target") {
    return raw;
  }
  return "all";
}

export function buildExclusiveCapabilitiesCsv(
  items: readonly ExclusiveCapabilityItem[],
  locale: "ko" | "en",
): string {
  const isKo = locale === "ko";
  const header = isKo
    ? ["식별자", "영역", "구현상태", "기술명", "독자구조요약", "현재한계", "연결라우트", "참조코드"]
    : [
        "ID",
        "Domain",
        "Status",
        "Title",
        "Unique Architecture",
        "Candid Limit",
        "Related Route",
        "Evidence Paths",
      ];

  const rows = items.map((item) => {
    const statusLabel = isKo
      ? ECOSYSTEM_STATUS_LABELS[item.status].ko
      : ECOSYSTEM_STATUS_LABELS[item.status].en;
    return [
      item.id,
      item.domainId,
      statusLabel,
      isKo ? item.title.ko : item.title.en,
      isKo ? item.whyUnique.ko : item.whyUnique.en,
      isKo ? item.honestLimit.ko : item.honestLimit.en,
      item.relatedRoute,
      item.evidencePaths.join(" | "),
    ];
  });

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeExclusiveCapabilitiesCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadExclusiveCapabilitiesCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
