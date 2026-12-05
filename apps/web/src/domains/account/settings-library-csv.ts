import type { RatingScale } from "@/shared/lib/store";

export interface SettingsLibrarySummaryCsvInput {
  exportedAt: string;
  ratingScale: RatingScale;
  experienceMode: string;
  ratings: Record<string, number>;
  reads: Record<string, string>;
  subscriptions: readonly string[] | Record<string, boolean>;
  collections: ReadonlyArray<{ id: string; name?: string; titleIds?: readonly string[] }>;
  recentlyViewedCount: number;
  recentSearchesCount: number;
}

export function escapeSettingsCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildSettingsLibrarySummaryCsv(input: SettingsLibrarySummaryCsvInput): string {
  const ratingEntries = Object.entries(input.ratings).sort(([a], [b]) => a.localeCompare(b));
  const readEntries = Object.entries(input.reads).sort(([a], [b]) => a.localeCompare(b));
  const subscriptionIds = Array.isArray(input.subscriptions)
    ? input.subscriptions
    : Object.entries(input.subscriptions)
        .filter(([, active]) => Boolean(active))
        .map(([titleId]) => titleId)
        .sort((a, b) => a.localeCompare(b));
  const rows: string[][] = [
    ["section", "itemKey", "value", "note"],
    ["summary", "exportedAt", input.exportedAt, "ISO-8601"],
    ["summary", "ratingScale", input.ratingScale, ""],
    ["summary", "experienceMode", input.experienceMode, ""],
    ["summary", "ratingsCount", String(ratingEntries.length), ""],
    ["summary", "readsCount", String(readEntries.length), ""],
    ["summary", "subscriptionsCount", String(subscriptionIds.length), ""],
    ["summary", "collectionsCount", String(input.collections.length), ""],
    ["summary", "recentlyViewedCount", String(input.recentlyViewedCount), ""],
    ["summary", "recentSearchesCount", String(input.recentSearchesCount), ""],
  ];

  for (const [titleId, score] of ratingEntries) rows.push(["rating", titleId, String(score), ""]);
  for (const [titleId, status] of readEntries) rows.push(["read", titleId, status, ""]);
  for (const titleId of subscriptionIds) rows.push(["subscription", titleId, "subscribed", ""]);
  for (const col of input.collections) rows.push(["collection", col.id, String(col.titleIds?.length ?? 0), col.name ?? ""]);
  return `\uFEFF${rows.map((cols) => cols.map(escapeSettingsCsvCell).join(",")).join("\r\n")}`;
}
