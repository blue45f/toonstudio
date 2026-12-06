import type { PromotionPost } from "../../../../../packages/core/src/promotion";

export type PromotionReaChannelId =
  | "canvas-first-ep-hook"
  | "pixiv-comic-pv-reel"
  | "tapas-ink-earlybird"
  | "comiket-booth-crosspromo";

export type PromotionReaHookWindowId =
  | "3sec-thumb-stop"
  | "15sec-cliffhanger"
  | "60sec-worldview";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePromotionBoardCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePromotionChannelParam(
  raw: string | null,
): PromotionReaChannelId {
  if (
    raw === "canvas-first-ep-hook" ||
    raw === "pixiv-comic-pv-reel" ||
    raw === "tapas-ink-earlybird" ||
    raw === "comiket-booth-crosspromo"
  ) {
    return raw;
  }
  return "canvas-first-ep-hook";
}

export function parsePromotionHookWindowParam(
  raw: string | null,
): PromotionReaHookWindowId {
  if (
    raw === "3sec-thumb-stop" ||
    raw === "15sec-cliffhanger" ||
    raw === "60sec-worldview"
  ) {
    return raw;
  }
  return "3sec-thumb-stop";
}

export function buildPromotionBoardCsv(
  posts: readonly PromotionPost[],
  channelId: PromotionReaChannelId,
  hookId: PromotionReaHookWindowId,
  isKo: boolean,
): string {
  const header = isKo
    ? [
        "게시물ID",
        "작품명",
        "소개제목",
        "작가명",
        "유형",
        "활동단계",
        "장르",
        "태그",
        "등록일",
        "시뮬채널",
        "훅구간",
      ]
    : [
        "Post ID",
        "Series Title",
        "Headline",
        "Creator",
        "Kind",
        "Stage",
        "Genre",
        "Tags",
        "Created At",
        "Sim Channel",
        "Hook Window",
      ];

  const visiblePosts = posts.filter((post) => !post.hidden && !post.archived);
  const rows = visiblePosts.map((post) => [
    post.id,
    post.seriesTitle,
    post.title,
    post.author.name,
    post.kind,
    post.stage,
    post.genre,
    post.tags.join(" / "),
    post.createdAt,
    channelId,
    hookId,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapePromotionBoardCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPromotionBoardCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
