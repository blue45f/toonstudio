import { useEffect, useState } from "react";

import { publicCatalogFetch } from "@/platform/api";
import { PLATFORMS } from "@/shared/lib/platforms";
import type { Title } from "@/shared/lib/types";
import type { ReaderDiaryIntent } from "./public/reader-diary-intent";

export type DiaryWork = Pick<Title, "id" | "title" | "totalEpisodes" | "availability">;

type WorkLookup = {
  intent: ReaderDiaryIntent;
  attempt: number;
} & ({ status: "ready"; work: DiaryWork } | { status: "missing" | "error" });

/** 일반 서재 조회와 다른 독립 읽기. 이 동작에는 한 작품의 정식 ID만 사용한다. */
export function useReaderDiaryWork(intent: ReaderDiaryIntent | null) {
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<WorkLookup | null>(null);

  useEffect(() => {
    if (!intent) return;
    const controller = new AbortController();
    const { signal } = controller;
    const params = new URLSearchParams({ ids: intent.titleId });
    const load = async () => {
      try {
        const response = await publicCatalogFetch(`/api/titles?${params}`, { signal });
        if (signal.aborted) return;
        if (response.status === 404) {
          setLookup({ intent, attempt, status: "missing" });
          return;
        }
        if (!response.ok) throw new Error("reader_diary_work_unavailable");
        const data: { items?: Title[] } = await response.json();
        if (signal.aborted) return;
        if (!Array.isArray(data?.items)) throw new Error("reader_diary_work_invalid");
        const [work] = data.items;
        if (data.items.length !== 1 || work?.id !== intent.titleId || work.slug !== intent.slug) {
          setLookup({ intent, attempt, status: "missing" });
          return;
        }
        if (typeof work.title !== "string" || !work.title.trim() || !Array.isArray(work.availability)) throw new Error("reader_diary_work_invalid");
        setLookup({ intent, attempt, status: "ready", work: {
          id: work.id,
          title: work.title,
          totalEpisodes: Number.isSafeInteger(work.totalEpisodes) && Number(work.totalEpisodes) > 0 ? work.totalEpisodes : undefined,
          availability: work.availability.filter(item => item && Object.hasOwn(PLATFORMS, item.platformId)),
        } });
      } catch {
        if (!signal.aborted) setLookup({ intent, attempt, status: "error" });
      }
    };
    // 취소된 마운트에서는 공개 조회도 시작하지 않는다.
    queueMicrotask(() => { if (!signal.aborted) void load(); });
    return () => controller.abort();
  }, [intent, attempt]);

  const current = lookup && lookup.intent === intent && lookup.attempt === attempt ? lookup : null;
  return {
    status: intent ? current?.status ?? "loading" : "idle",
    work: current?.status === "ready" ? current.work : null,
    retry: () => setAttempt(count => count + 1),
  } as const;
}
