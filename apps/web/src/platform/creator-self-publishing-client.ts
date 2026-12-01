// 자체 연재 클라이언트 — 릴리스 승인·게시(즉시/예약)·게시 취소·예약 목록·
// 예약 취소·연재 통계. creator-client.ts의 파일 크기 래칫을 넘기지 않기 위해
// 분리했다. BASE/callOrThrow는 creator-client.ts에서 재사용한다.
import type {
  CreatorCommunityPublicationSummary,
  CreatorCommunityReleaseSummary,
} from "@/shared/lib/creator-community-publication-contract";
import { api } from "@/platform/api";

import { BASE, callOrThrow } from "./creator-client";

// ── 자체 연재: 릴리스 승인·게시(즉시/예약)·취소 ─────────────────────────
export type ReleasePublishVisibility = "public" | "unlisted";

export async function decideWorkRelease(
  id: string,
  releaseId: string,
  input: { action: "approve" | "reject"; note?: string }
): Promise<CreatorCommunityReleaseSummary> {
  return callOrThrow(
    () =>
      api.post<CreatorCommunityReleaseSummary>(
        `${BASE}/works/${encodeURIComponent(id)}/releases/${encodeURIComponent(releaseId)}/decide`,
        input
      ),
    "릴리스 승인 결정을 처리하지 못했어요."
  );
}

export async function publishWorkRelease(
  id: string,
  releaseId: string,
  input: {
    visibility?: ReleasePublishVisibility;
    scheduledAt?: string;
    canonicalSlug?: string;
  }
): Promise<CreatorCommunityPublicationSummary> {
  return callOrThrow(
    () =>
      api.post<CreatorCommunityPublicationSummary>(
        `${BASE}/works/${encodeURIComponent(id)}/releases/${encodeURIComponent(releaseId)}/publish`,
        input
      ),
    "릴리스를 게시하지 못했어요."
  );
}

export async function unpublishWork(id: string): Promise<CreatorCommunityPublicationSummary> {
  return callOrThrow(
    () =>
      api.post<CreatorCommunityPublicationSummary>(
        `${BASE}/works/${encodeURIComponent(id)}/unpublish`
      ),
    "게시 취소를 처리하지 못했어요."
  );
}

export interface ScheduledPublicationItem {
  workId: string;
  releaseId: string | null;
  releaseNo: number | null;
  episodeNo: number | null;
  title: string;
  scheduledAt: string;
  visibility: string;
  canonicalSlug: string;
  source: "release" | "legacy";
}

export interface ScheduledPublicationList {
  seriesId: string;
  seriesStatus: string;
  items: ScheduledPublicationItem[];
}

export async function cancelScheduledPublication(id: string): Promise<{
  workId: string;
  source: "release" | "legacy";
  state: "unpublished";
}> {
  return callOrThrow(
    () =>
      api.post<{ workId: string; source: "release" | "legacy"; state: "unpublished" }>(
        `${BASE}/works/${encodeURIComponent(id)}/scheduled-publication/cancel`
      ),
    "예약 공개를 취소하지 못했어요."
  );
}

export async function listScheduledPublications(
  seriesId: string,
  signal?: AbortSignal
): Promise<ScheduledPublicationList> {
  return callOrThrow(
    () =>
      api.get<ScheduledPublicationList>(
        `${BASE}/series/${encodeURIComponent(seriesId)}/scheduled-publications`,
        { signal }
      ),
    "예약 공개 목록을 불러오지 못했어요."
  );
}

export interface SeriesEpisodeStat {
  workId: string;
  episodeNo: number | null;
  title: string;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  bookmarks: number;
}

export interface SeriesStats {
  seriesId: string;
  seriesStatus: string;
  episodes: SeriesEpisodeStat[];
  totals: {
    episodes: number;
    views: number;
    likes: number;
    comments: number;
    bookmarks: number;
    followers: number;
  };
}

export async function getSeriesStats(
  seriesId: string,
  signal?: AbortSignal
): Promise<SeriesStats> {
  return callOrThrow(
    () => api.get<SeriesStats>(`${BASE}/series/${encodeURIComponent(seriesId)}/stats`, { signal }),
    "연재 통계를 불러오지 못했어요."
  );
}

