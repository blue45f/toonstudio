import type { ResearchCount } from "@/shared/lib/catalog-research";

export interface CatalogFacetDistributionInput {
  readonly snapshotHash: string;
  readonly totalFiltered: number;
  readonly genres: readonly ResearchCount[];
  readonly platforms: readonly ResearchCount[];
  readonly tags: readonly ResearchCount[];
}

export function escapeCatalogFacetCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 현재 검색 조건의 장르·플랫폼·태그 수록 분포 요약을 UTF-8 BOM CSV로 직렬화한다. */
export function buildCatalogFacetDistributionCsv(
  input: CatalogFacetDistributionInput,
): string {
  const rows: string[][] = [
    ["snapshotHash", "totalFiltered", "facetGroup", "name", "count", "sharePercent"],
  ];
  const appendGroup = (groupName: string, items: readonly ResearchCount[], limit: number) => {
    for (const item of items.slice(0, limit)) {
      rows.push([
        input.snapshotHash,
        String(input.totalFiltered),
        groupName,
        item.name,
        String(item.count),
        item.share.toFixed(1),
      ]);
    }
  };
  appendGroup("genre", input.genres, 12);
  appendGroup("platform", input.platforms, 12);
  appendGroup("tag", input.tags, 16);
  if (rows.length === 1) {
    rows.push([input.snapshotHash, String(input.totalFiltered), "none", "", "0", "0.0"]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCatalogFacetCsvCell).join(",")).join("\r\n")}`;
}
