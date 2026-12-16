import type { GalleryView } from "./gallery-query";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeCreateGalleryCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildCreateGalleryViewCsv(view: GalleryView): string {
  const header = ["항목", "선택값"];
  const rows: readonly [string, string][] = [
    ["탭", String(view.tab)],
    ["정렬", String(view.query.sort)],
    ["태그", String(view.query.tag ?? "")],
    ["콘텐츠구분", String(view.query.contentType ?? "all")],
    ["창작증명", String(view.query.provenance ?? "all")],
    ["포트폴리오", String(view.query.portfolio ? "Y" : "N")],
  ];

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeCreateGalleryCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCreateGalleryViewCsv(
  view: GalleryView,
  filename = "toonstudio-gallery-filter-snapshot.csv",
): void {
  const csv = buildCreateGalleryViewCsv(view);
  downloadCsvFile(filename, csv);
}
