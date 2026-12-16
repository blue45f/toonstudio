import type { CreatorResource } from "@/shared/lib/creator-resources";
import type { ContentFormat, ContentPack } from "./content-packs";
import { escapeCsvCell } from "@/shared/lib/csv";

export function parseContentPackCategory(
  raw: string | null,
  packs: readonly ContentPack[],
  defaultAllLabel: string,
): string {
  if (!raw || raw === "all" || raw === defaultAllLabel) return defaultAllLabel;
  return packs.some((item) => item.category === raw) ? raw : defaultAllLabel;
}

export function escapeContentPackCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

/** 선택한 오픈 콘텐츠 팩과 출처 목록·라이선스·제작 메모를 UTF-8 BOM CSV로 직렬화한다. */
export function buildContentPackSourcesCsv(
  pack: ContentPack,
  format: ContentFormat,
  sources: readonly CreatorResource[],
  notes: string,
): string {
  const rows: string[][] = [
    [
      "packId",
      "packTitle",
      "format",
      "resourceId",
      "provider",
      "title",
      "creator",
      "license",
      "sourceUrl",
      "notes",
    ],
  ];
  if (sources.length === 0) {
    rows.push([
      pack.id,
      pack.title,
      format,
      "",
      "",
      "template-only",
      "",
      "",
      "",
      notes.trim(),
    ]);
  } else {
    for (const item of sources) {
      rows.push([
        pack.id,
        pack.title,
        format,
        item.id,
        item.provider,
        item.title,
        item.creator,
        item.license,
        item.sourceUrl,
        notes.trim(),
      ]);
    }
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeContentPackCsvCell).join(",")).join("\r\n")}`;
}
