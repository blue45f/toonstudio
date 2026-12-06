import { RESOURCE_LABELS, type CreatorResource, type ResourceProvider } from "@/shared/lib/creator-resources";

export type BookProviderFilter = "all" | "openlibrary" | "googlebooks" | "openbd";

export const BOOK_PROVIDER_FILTERS: readonly { id: BookProviderFilter; provider?: ResourceProvider }[] = [
  { id: "all" },
  { id: "openlibrary", provider: "openlibrary" },
  { id: "googlebooks", provider: "googlebooks" },
  { id: "openbd", provider: "openbd" },
];

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeGlobalBooksCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseBookProviderFilter(raw: string | null): BookProviderFilter {
  if (raw === "openlibrary" || raw === "googlebooks" || raw === "openbd") {
    return raw;
  }
  return "all";
}

export function filterBookResourcesByProvider(
  items: readonly CreatorResource[],
  providerFilter: BookProviderFilter,
): CreatorResource[] {
  if (providerFilter === "all") return [...items];
  return items.filter((item) => item.provider === providerFilter);
}

function resolveBookUsageCategory(item: CreatorResource): string {
  if (item.license === "book-promotion") return "도서 소개 목적";
  if (item.license === "CC0") return "공개 이용 확인";
  return "메타데이터·원문 링크";
}

export function buildGlobalBooksBibliographyCsv(items: readonly CreatorResource[]): string {
  const header = [
    "판본ID",
    "제공처",
    "제목",
    "저자",
    "출판연도",
    "ISBN",
    "이용구분",
    "크레딧",
    "원문URL",
    "조회시각",
  ];
  const rows = items.map((item) => [
    item.id,
    RESOURCE_LABELS[item.provider] ?? item.provider,
    item.title,
    item.creator || "",
    item.dateLabel || "",
    item.isbn || "",
    resolveBookUsageCategory(item),
    item.credit || "",
    item.sourceUrl,
    item.fetchedAt,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeGlobalBooksCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
