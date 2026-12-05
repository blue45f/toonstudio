import { SHOWCASE_COLLABORATION_TRACKS } from "@/shared/navigation/webtoon-platform-router-ux-model";

function escapeShowcaseCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildShowcaseViewSpecCsv(input: {
  exportedAt: string;
  tab: string;
  sort: string;
  contentType: string;
  tag: string;
  searchText: string;
}): string {
  const rows: string[][] = [
    ["section", "key", "value", "detail"],
    ["meta", "exportedAt", input.exportedAt, "ISO-8601"],
    ["filter", "tab", input.tab, ""],
    ["filter", "sort", input.sort, ""],
    ["filter", "contentType", input.contentType, ""],
    ["filter", "tag", input.tag, ""],
    ["filter", "searchText", input.searchText, ""],
  ];
  for (const track of SHOWCASE_COLLABORATION_TRACKS) {
    rows.push(["track", track.id, track.route, `${track.label} | ${track.ctaLabel}`]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeShowcaseCsvCell).join(",")).join("\r\n")}`;
}
