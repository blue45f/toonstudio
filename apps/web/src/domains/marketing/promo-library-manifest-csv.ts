import { PROMO_VIDEO_CATEGORIES, type PromoVideoItem } from "./promo-video-library";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPromoLibraryManifestCsv(
  items: readonly PromoVideoItem[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["클립 ID", "분류", "제목", "가로(px)", "세로(px)", "길이", "쓰는 곳", "원본 MP4 경로"]
    : ["Clip ID", "Category", "Title", "Width(px)", "Height(px)", "Duration", "Used On", "MP4 Source"];
  const rows = items.map((item) => {
    const category = PROMO_VIDEO_CATEGORIES.find((entry) => entry.id === item.categoryId);
    const categoryLabel = category ? (isKo ? category.ko.title : category.en.title) : item.categoryId;
    const title = isKo ? item.ko.title : item.en.title;
    const usage = isKo ? item.usage.ko : item.usage.en;
    return [
      item.id,
      categoryLabel,
      title,
      item.width,
      item.height,
      item.durationLabel,
      usage,
      item.src,
    ].map(escapeCsvCell).join(",");
  });
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}
