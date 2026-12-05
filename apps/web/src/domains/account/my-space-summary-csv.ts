export interface MySpaceSummaryCsvInput {
  exportedAt: string;
  roleFilter: string;
  searchQuery: string;
  readsCount: number;
  ratingsCount: number;
  collectionsCount: number;
  recentEntries: ReadonlyArray<{ id: string; href: string; visitedAt: number }>;
  destinations: ReadonlyArray<readonly [string, string, string, string]>;
}

export function escapeMySpaceCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMySpaceSummaryCsv(input: MySpaceSummaryCsvInput): string {
  const rows: string[][] = [
    ["section", "key", "value", "detail"],
    ["meta", "exportedAt", input.exportedAt, "ISO-8601"],
    ["filter", "role", input.roleFilter, input.searchQuery],
    ["activity", "readsCount", String(input.readsCount), ""],
    ["activity", "ratingsCount", String(input.ratingsCount), ""],
    ["activity", "collectionsCount", String(input.collectionsCount), ""],
  ];
  for (const entry of input.recentEntries) {
    const visitedIso = Number.isFinite(entry.visitedAt) && entry.visitedAt > 0
      ? new Date(entry.visitedAt).toISOString()
      : "";
    rows.push(["recent", entry.id, entry.href, visitedIso]);
  }
  for (const [title, body, href, category] of input.destinations) {
    rows.push(["destination", title, href, `${category} | ${body}`]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeMySpaceCsvCell).join(",")).join("\r\n")}`;
}
