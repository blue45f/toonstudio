import type {
  PromotionComment,
  PromotionPost,
} from "../../../../../packages/core/src/promotion";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePromotionPostCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePromotionCommentQueryParam(raw: string | null): string {
  return (raw ?? "").trim().slice(0, 80);
}

export function filterPromotionComments(
  comments: readonly PromotionComment[],
  query: string,
): PromotionComment[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...comments];
  return comments.filter((comment) => {
    if (comment.deleted) return false;
    return (
      comment.text.toLowerCase().includes(normalized) ||
      comment.author.name.toLowerCase().includes(normalized)
    );
  });
}

export function buildPromotionPostSummaryCsv(
  post: PromotionPost,
  comments: readonly PromotionComment[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["구분", "작성자", "제목또는내용", "단계또는좋아요", "등록일"]
    : ["Record Type", "Author", "Title or Comment", "Stage or Likes", "Created At"];

  if (post.hidden || post.archived) {
    return `\uFEFF${header.map(escapePromotionPostCsvCell).join(",")}`;
  }

  const postRow = [
    isKo ? "작품소개" : "Post",
    post.author.name,
    `${post.seriesTitle} — ${post.title}`,
    `${post.stage} / ${post.genre}`,
    post.createdAt,
  ];

  const commentRows = comments
    .filter((comment) => !comment.deleted)
    .map((comment) => [
      isKo ? "응원댓글" : "Comment",
      comment.author.name,
      comment.text,
      String(comment.likes),
      comment.createdAt,
    ]);

  const lines = [header, postRow, ...commentRows].map((cols) =>
    cols.map(escapePromotionPostCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPromotionPostCsv(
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
