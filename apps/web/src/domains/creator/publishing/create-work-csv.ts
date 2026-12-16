import type { WorkDetail } from "@/platform/creator-client";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeCreateWorkCsvCell(raw: string | number | boolean | null | undefined): string {
  return escapeCsvCell(raw);
}

export function buildCreateWorkMetadataCsv(work: WorkDetail, sharePath: string): string {
  const header = [
    "작품ID",
    "제목",
    "작가명",
    "형식",
    "게시상태",
    "페이지수",
    "좋아요",
    "북마크",
    "조회수",
    "태그",
    "시리즈명",
    "회차번호",
    "등록일시",
    "공유경로",
  ];
  const row = [
    work.id,
    work.title,
    work.author.name,
    work.format,
    work.status,
    work.pages.length,
    work.likes,
    work.bookmarks ?? 0,
    work.views,
    work.tags.join(" | "),
    work.series?.title ?? "",
    work.episodeNo ?? "",
    work.createdAt,
    sharePath,
  ];
  const lines = [header, row].map((cols) =>
    cols.map((cell) => escapeCreateWorkCsvCell(cell)).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCreateWorkMetadataCsv(work: WorkDetail, sharePath: string): void {
  const csv = buildCreateWorkMetadataCsv(work, sharePath);
  const safeId = work.id.replace(/[^a-zA-Z0-9_-]/g, "-") || "work";
  downloadCsvFile(`toonstudio-work-${safeId}.csv`, csv, { revokeDelayMs: 1000 });
}
