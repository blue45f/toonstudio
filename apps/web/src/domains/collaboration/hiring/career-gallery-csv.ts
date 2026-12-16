import type { CreatorCareerPublic } from "../../../../../../packages/contracts/src/creator-hiring";
import { escapeCsvCell } from "@/shared/lib/csv";

export function escapeCareerCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildCareerGalleryCsv(
  items: readonly CreatorCareerPublic[],
  confirmedIds: ReadonlySet<string>,
): string {
  const rows: string[][] = [
    ["id", "displayName", "title", "role", "startMonth", "endMonth", "episodes", "peerConfirmed", "portfolioUrl"],
  ];
  for (const item of items) {
    const episodes = item.episodeFrom !== null ? `${item.episodeFrom}~${item.episodeTo ?? ""}` : "";
    rows.push([
      item.id,
      item.displayName,
      item.title,
      item.role,
      item.startMonth,
      item.endMonth ?? "ongoing",
      episodes,
      String(confirmedIds.has(item.id)),
      item.portfolioUrl,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCareerCsvCell).join(",")).join("\r\n")}`;
}
