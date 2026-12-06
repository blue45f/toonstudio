import type { GalleryView } from "./publishing/gallery-query";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeCreateGalleryCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildCreateGalleryViewCsv(view: GalleryView): string {
  const header = ["항목", "선택값"];
  const rows: readonly [string, string][] = [
    ["탭", String(view.tab)],
    ["정렬", String(view.sort)],
    ["검색어", String(view.q ?? "")],
    ["태그", String(view.tag ?? "")],
    ["콘텐츠구분", String(view.content ?? "all")],
    ["창작증명", String(view.provenance ?? "all")],
    ["포트폴리오", String(view.portfolio ? "Y" : "N")],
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
