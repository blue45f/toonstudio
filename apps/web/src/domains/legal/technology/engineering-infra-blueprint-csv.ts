import { COMMERCIAL_FREE_INFRA_CATALOG } from "@/domains/creator/public/studio-zero-overage-infra";

export type InfraCatalogItem = (typeof COMMERCIAL_FREE_INFRA_CATALOG)[number];

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringInfraCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringInfraCatalogCsv(
  providers: readonly InfraCatalogItem[] = COMMERCIAL_FREE_INFRA_CATALOG,
): string {
  const header = ["식별자", "공급자", "과금안전등급", "가동상태", "콜드스타트허용", "역할", "무료한도", "차단가드"];
  const rows = providers.map((item) => [
    item.id,
    item.name,
    item.billingSafetyTier,
    item.state,
    item.coldStartAllowed ? "Y" : "N",
    item.roleKo,
    item.freeQuotaSummary,
    item.hardGuardSummary,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringInfraCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringInfraCatalogCsv(
  providers: readonly InfraCatalogItem[] = COMMERCIAL_FREE_INFRA_CATALOG,
  filename = "toonstudio-infrastructure-blueprint.csv",
): void {
  const csv = buildEngineeringInfraCatalogCsv(providers);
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
