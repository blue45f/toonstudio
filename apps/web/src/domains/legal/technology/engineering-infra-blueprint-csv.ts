import { COMMERCIAL_FREE_INFRA_CATALOG } from "@/domains/creator/public/studio-zero-overage-infra";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type InfraCatalogItem = (typeof COMMERCIAL_FREE_INFRA_CATALOG)[number];

export function escapeEngineeringInfraCsvCell(raw: string): string {
  return escapeCsvCell(raw);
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
  downloadCsvFile(filename, csv);
}
