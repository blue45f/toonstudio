import type { MarketWishlistCollection } from "../hooks/use-market-collections";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMarketWishlistCsv(
  ids: readonly string[],
  resolvedMap: Readonly<Record<string, CreatorMarketplaceResourceRecord>>,
  collections: readonly MarketWishlistCollection[],
  memos: Readonly<Record<string, string>>,
  isKo: boolean,
): string {
  const header = isKo
    ? ["소재 ID", "소재명", "종류", "배정 무드보드", "제작 메모"]
    : ["Resource ID", "Name", "Kind", "Moodboards", "Creator Memo"];
  const body = ids.map((id) => {
    const rec = resolvedMap[id];
    const boardNames = collections
      .filter((col) => col.resourceIds.includes(id))
      .map((col) => col.name)
      .join(" / ");
    return [
      id,
      rec?.name ?? (isKo ? "(미확인 소재)" : "(Unresolved)"),
      rec?.kind ?? "",
      boardNames,
      memos[id] ?? "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
