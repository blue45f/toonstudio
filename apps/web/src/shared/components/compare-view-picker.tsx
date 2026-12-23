import { restStatusText } from "../rest-status-i18n";
import { apiFetch } from "@/platform/api";
import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";

import { MiniPoster } from "./rank-row";
import { TitlePoster } from "./title-poster";

import type { Title } from "@/shared/lib/types";

import { statsAreEstimated } from "@/shared/lib/estimate";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { TYPE_LABEL } from "@/shared/lib/taxonomy";

export function Picker({
  place,
  value,
  onPick,
  onClear,
}: {
  /** 비교에서 몇째 작품인지. 두 칸이 이름으로 구분된다. */
  place: 1 | 2;
  value: Title | null;
  onPick: (t: Title) => void;
  onClear: () => void;
}) {
  const bt = useBilingual("ComparePicker");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Title[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const query = q.trim();
    if (!query) return;

    const controller = new AbortController();
    apiFetch(`/api/titles?q=${encodeURIComponent(query)}&limit=6`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("search failed"))))
      .then((data: { items?: Title[] }) => {
        setResults(data.items ?? []);
        setFailed(false);
      })
      .catch((error) => {
        if ((error as Error).name !== "AbortError") {
          setResults([]);
          setFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [q, attempt]);

  if (value) {
    return (
      <div className="relative">
        <button
          onClick={onClear}
          className="absolute right-2 top-2 z-10 grid min-h-11 min-w-11 place-items-center rounded-lg border border-[oklch(0.95_0.01_85/0.22)] bg-[oklch(0.16_0.01_70/0.58)] text-[oklch(0.95_0.01_85/0.82)] backdrop-blur-md [-webkit-backdrop-filter:blur(12px)] transition-colors hover:text-fg motion-reduce:transition-none"
          aria-label={place === 1 ? bt("첫째 작품 빼기", "Remove the first title") : bt("둘째 작품 빼기", "Remove the second title")}
        >
          <X size={14} />
        </button>
        <TitlePoster title={value} size="md" />
        <p className="mt-2 truncate text-center text-sm font-semibold">{value.title}</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-line bg-card">
      <div className="flex items-center gap-2 px-3">
        <Search size={15} className="text-fg-3" />
        <input
          type="search"
          value={q}
          onChange={(e) => {
            const next = e.target.value;
            setQ(next);
            setFailed(false);
            if (!next.trim()) {
              setResults([]);
              setLoading(false);
            } else {
              setLoading(true);
            }
          }}
          placeholder={restStatusText("rest.status.comparePicker.searchPrompt", "비교할 작품을 검색하세요")}
          aria-label={place === 1 ? bt("첫째 작품 검색", "Search the first title") : bt("둘째 작품 검색", "Search the second title")}
          className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-3"
        />
      </div>
      {q.trim() ? (
      <div className="max-h-72 overflow-y-auto border-t border-line p-1.5" aria-busy={loading}>
        {results.length === 0 ? (
          failed && !loading ? (
            <div role="alert" className="px-2 py-6 text-center">
              <p className="text-xs text-fg-3">
                {restStatusText("rest.status.comparePicker.searchFailed", "검색하지 못했어요")}
              </p>
              <button
                type="button"
                onClick={() => {
                  setFailed(false);
                  setLoading(true);
                  setAttempt((n) => n + 1);
                }}
                className="mt-2 min-h-11 rounded-lg border border-line px-4 text-sm transition-colors hover:bg-raised motion-reduce:transition-none"
              >
                {restStatusText("rest.status.comparePicker.retry", "다시 시도")}
              </button>
            </div>
          ) : (
            <p className="px-2 py-8 text-center text-xs text-fg-3">
              {loading ? restStatusText("rest.status.comparePicker.searching", "검색 중") : restStatusText("rest.status.comparePicker.noResults", "결과 없음")}
            </p>
          )
        ) : (
          results.map((t) => (
            <button
              key={t.id}
              onClick={() => onPick(t)}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-raised motion-reduce:transition-none"
            >
              <MiniPoster title={t} className="w-8 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{t.title}</span>
                <span className="text-xs text-fg-3">
                  {TYPE_LABEL[t.type]} · ★{statsAreEstimated(t) ? "≈" : ""}{t.stats.ratingAvg.toFixed(1)}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
      ) : null}
    </div>
  );
}
