import {
  FEEDBACK_PROGRESS,
  isFeedbackKind,
  type FeedbackEntry,
  type FeedbackKind,
  type FeedbackProgress,
} from "@toonstudio/contracts/feedback";

import type { FeedbackFilters } from "./feedback/use-feedback-feed";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface FeedbackPostCsvRow {
  readonly id: string;
  readonly category: FeedbackKind;
  readonly progress: FeedbackProgress;
  readonly title: string;
  readonly voteCount: number;
  readonly replyCount: number;
  readonly createdAt: string;
  readonly status?: FeedbackEntry["status"];
  readonly text?: string;
  readonly author?: { readonly id?: string; readonly name: string; readonly avatar?: string };
  readonly viewerVoted?: boolean;
  readonly answeredAt?: string | null;
}

export function hydrateFeedbackBoardFilters(
  baseFilters: FeedbackFilters,
  search: string,
): FeedbackFilters {
  const params = new URLSearchParams(search);
  const rawCat = params.get("category");
  const category = isFeedbackKind(rawCat) ? rawCat : baseFilters.category;
  const rawProgress = params.get("progress");
  const progress =
    rawProgress && (FEEDBACK_PROGRESS as readonly string[]).includes(rawProgress)
      ? (rawProgress as FeedbackProgress)
      : baseFilters.progress;
  const rawQuery = params.get("q");
  const query = rawQuery ? rawQuery.trim().slice(0, 200) : baseFilters.query;

  return {
    ...baseFilters,
    category,
    progress,
    query,
  };
}

export function buildFeedbackBoardSearch(
  currentSearch: string,
  filters: FeedbackFilters,
): string {
  const params = new URLSearchParams(currentSearch);
  if (filters.category !== "all") params.set("category", filters.category);
  else params.delete("category");

  if (filters.progress !== "all") params.set("progress", filters.progress);
  else params.delete("progress");

  if (filters.query.trim()) params.set("q", filters.query.trim());
  else params.delete("q");

  if (filters.tag.trim()) params.set("tag", filters.tag.trim());
  else params.delete("tag");

  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function buildFeedbackPostsCsv(
  items: readonly FeedbackPostCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["ID", "Category", "Progress", "Title", "Votes", "Replies", "Created At"]
      : ["식별자", "분류", "처리 상태", "제목", "공감 수", "댓글 수", "등록 시각"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const post of items) {
    rows.push([
      escapeCsvCell(post.id),
      escapeCsvCell(post.category),
      escapeCsvCell(post.progress),
      escapeCsvCell(post.title),
      escapeCsvCell(post.voteCount),
      escapeCsvCell(post.replyCount),
      escapeCsvCell(post.createdAt),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadFeedbackPostsCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
