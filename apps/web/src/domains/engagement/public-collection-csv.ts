import type { ReadState, Title } from "@/shared/lib/types";

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPublicCollectionCsv(
  titles: readonly Title[],
  reads: Readonly<Record<string, ReadState | undefined>>,
  isKo: boolean,
): string {
  const header = isKo
    ? ["작품 ID", "제목", "장르", "내 독서 상태"]
    : ["Title ID", "Title", "Genre", "My Reading Status"];
  const statusLabel = (state: ReadState | undefined): string => {
    if (state === "done") return isKo ? "완독" : "Completed";
    if (state === "reading") return isKo ? "보는 중" : "Reading";
    if (state === "want") return isKo ? "보고싶다" : "Want to read";
    return isKo ? "안 읽음" : "Unread";
  };
  const rows = titles.map((item) =>
    [
      item.id,
      item.title,
      Array.isArray(item.genres) ? item.genres.join(" / ") : "",
      statusLabel(reads[item.id]),
    ]
      .map((cell) => escapeCsvCell(String(cell ?? "")))
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}
