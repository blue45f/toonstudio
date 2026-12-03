import { useEffect, useState } from "react";

import { apiFetch } from "@/platform/api";
import type { Title } from "@/shared/lib/types";

type CatalogLookup = {
  ids: string;
  attempt: number;
  titlesById: Readonly<Record<string, Title>>;
  failed: boolean;
};

const NO_TITLES: Readonly<Record<string, Title>> = {};

/** 개인 기록과 공개 작품 조회는 서로 다른 성공·실패 상태를 가진다. */
export function useLibraryCatalogTitles(ids: string, hydrated: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<CatalogLookup | null>(null);

  useEffect(() => {
    if (!hydrated || !ids) return;
    const controller = new AbortController();
    const expectedIds = new Set(ids.split(","));

    async function load() {
      try {
        const response = await apiFetch(`/api/titles?ids=${encodeURIComponent(ids)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("library_catalog_lookup_failed");
        const body: { items?: Title[] } = await response.json();
        if (!body || !Array.isArray(body.items)) throw new Error("library_catalog_response_invalid");
        const entries = body.items.filter((title) => title && expectedIds.has(title.id));
        if (!controller.signal.aborted) {
          setLookup({ ids, attempt, failed: false, titlesById: Object.fromEntries(entries.map((title) => [title.id, title])) });
        }
      } catch {
        if (!controller.signal.aborted) {
          setLookup((previous) => ({
            ids, attempt, failed: true, titlesById: previous?.ids === ids ? previous.titlesById : NO_TITLES,
          }));
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [attempt, hydrated, ids]);

  const sameRecords = lookup?.ids === ids;
  const current = sameRecords && lookup.attempt === attempt;
  return {
    titlesById: sameRecords ? lookup.titlesById : NO_TITLES,
    status: !ids ? "ready" : !current ? "loading" : lookup.failed ? "error" : "ready",
    retry: () => setAttempt((value) => value + 1),
  } as const;
}
