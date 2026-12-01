import { Check, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";

import { MiniPoster } from "./rank-row";
import { ONBOARDING_GENRES } from "./recommend-view-types";

import type { Title } from "@/shared/lib/types";

import { genreColor } from "@/shared/lib/genre-color";
import { cn } from "@/shared/lib/utils";

export interface RecommendOnboardingProps {
  initialGenres: string[];
  popular: Title[];
  onComplete: (
    selectedGenres: string[],
    selectedTitles: string[],
    selectedFormat: "all" | "webtoon" | "webnovel",
    selectedStatus: "all" | "ongoing" | "completed"
  ) => void;
  onCancel: () => void;
}

export function RecommendOnboarding({
  initialGenres,
  popular,
  onComplete,
  onCancel,
}: RecommendOnboardingProps) {
  const [onboardingStep, setOnboardingStep] = useState(1);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(initialGenres);
  const [selectedTitles, setSelectedTitles] = useState<string[]>([]);
  const [selectedFormat, setSelectedFormat] = useState<"all" | "webtoon" | "webnovel">("all");
  const [selectedStatus, setSelectedStatus] = useState<"all" | "ongoing" | "completed">("all");

  const onboardingTitles = popular.slice(0, 12);

  const handleComplete = () => {
    onComplete(selectedGenres, selectedTitles, selectedFormat, selectedStatus);
  };

  return (
    <div className="rounded-2xl border border-line bg-panel p-4 sm:p-8 max-w-2xl mx-auto my-6 space-y-6 shadow-xl relative overflow-hidden animate-fade-in">
      {/* Progress Bar */}
      <div className="flex items-center justify-between text-xs text-fg-3">
        <span className="font-semibold text-accent flex items-center gap-1">
          <SlidersHorizontal size={13} aria-hidden="true" />
          취향 찾기
        </span>
        <span className="tabular-nums">{onboardingStep}/3단계</span>
      </div>
      <div className="h-1.5 w-full bg-line/40 rounded-full overflow-hidden">
        <div
          className="h-full bg-accent transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${(onboardingStep / 3) * 100}%` }}
        />
      </div>

      {onboardingStep === 1 && (
        <div className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-xl font-bold tracking-tight">좋아하는 장르를 2개 이상 골라 주세요</h2>
            <p className="text-xs text-fg-3">고른 장르에 맞춰 볼 만한 작품을 골라 드려요.</p>
          </div>
          
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ONBOARDING_GENRES.map((g) => {
              const selected = selectedGenres.includes(g);
              const color = genreColor(g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setSelectedGenres((prev) =>
                      prev.includes(g) ? prev.filter((item) => item !== g) : [...prev, g]
                    );
                  }}
                  style={{
                    borderColor: selected ? color : undefined,
                    backgroundColor: selected ? `${color}18` : undefined,
                    boxShadow: selected ? `0 0 12px -3px ${color}40` : undefined,
                  }}
                  className={cn(
                    "rounded-xl border border-line bg-card p-3 text-sm font-semibold transition-[background-color,border-color,color] duration-150 hover:bg-raised/85 motion-reduce:transition-none cursor-pointer flex items-center justify-center h-12",
                    selected ? "text-fg font-bold" : "text-fg-2 hover:border-line-strong"
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} />
                    {g}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-line/45">
            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-5 py-2.5 text-xs font-semibold text-fg-2 hover:bg-raised cursor-pointer transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none"
              >
                <X size={13} aria-hidden="true" />
                닫기
              </button>
            ) : <div />}
            <button
              type="button"
              disabled={selectedGenres.length < 2}
              onClick={() => setOnboardingStep(2)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-6 py-2.5 text-xs font-semibold text-on-accent shadow-md hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-[background-color,opacity,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
            >
              다음 단계로
            </button>
          </div>
        </div>
      )}

      {onboardingStep === 2 && (
        <div className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-xl font-bold tracking-tight">재미있게 봤거나 좋아하는 작품을 골라 주세요</h2>
            <p className="text-xs text-fg-3">고른 작품과 결이 비슷한 작품을 더 많이 추천해요. 고를 작품이 없으면 바로 넘어가도 돼요.</p>
          </div>
          
          {onboardingTitles.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 max-h-[300px] overflow-y-auto pr-1">
              {onboardingTitles.map((t) => {
                const selected = selectedTitles.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedTitles((prev) =>
                        prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                      );
                    }}
                    className={cn(
                      "relative flex flex-col items-center p-2 rounded-xl border bg-card transition-[background-color,border-color,transform] duration-150 hover:scale-[1.02] motion-reduce:transition-none motion-reduce:transform-none cursor-pointer",
                      selected
                        ? "border-accent bg-accent-soft/30 ring-2 ring-accent/10"
                        : "border-line"
                    )}
                  >
                    <MiniPoster title={t} className="w-14 aspect-[3/4] rounded shadow-sm" />
                    <span className="mt-1.5 block text-[0.65rem] font-semibold text-fg text-center line-clamp-1 w-full px-1">
                      {t.title}
                    </span>
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 bg-accent text-on-accent rounded-full size-4 flex items-center justify-center text-[10px] font-bold shadow">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-fg-3 py-10 text-center">고를 수 있는 작품을 불러오는 중이에요…</p>
          )}

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-line/45">
            <button
              type="button"
              onClick={() => setOnboardingStep(1)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-5 py-2.5 text-xs font-semibold text-fg-2 hover:bg-raised cursor-pointer transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none"
            >
              이전으로
            </button>
            <button
              type="button"
              onClick={() => setOnboardingStep(3)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-6 py-2.5 text-xs font-semibold text-on-accent shadow-md hover:bg-accent/90 cursor-pointer transition-[background-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
            >
              {selectedTitles.length > 0 ? "다음 단계로" : "선택 없이 건너뛰기"}
            </button>
          </div>
        </div>
      )}

      {onboardingStep === 3 && (
        <div className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-xl font-bold tracking-tight">마지막으로 감상 취향을 알려 주세요</h2>
            <p className="text-xs text-fg-3">원하는 형식과 연재 상태를 고르면 목록을 더 정확하게 맞춰요.</p>
          </div>
          
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-fg-3">선호 포맷</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { value: "all", label: "웹툰 & 웹소설" },
                  { value: "webtoon", label: "웹툰만" },
                  { value: "webnovel", label: "웹소설만" },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSelectedFormat(opt.value as "all" | "webtoon" | "webnovel")}
                    className={cn(
                      "min-h-11 flex-1 rounded-xl border p-3 text-xs font-semibold transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none cursor-pointer",
                      selectedFormat === opt.value
                        ? "border-accent bg-accent-soft/30 text-accent shadow-sm"
                        : "border-line bg-card text-fg-2 hover:bg-raised"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-fg-3">선호 상태</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { value: "all", label: "전체 상태" },
                  { value: "completed", label: "정주행 완결작" },
                  { value: "ongoing", label: "연재 중인 작품" },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSelectedStatus(opt.value as "all" | "ongoing" | "completed")}
                    className={cn(
                      "min-h-11 flex-1 rounded-xl border p-3 text-xs font-semibold transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none cursor-pointer",
                      selectedStatus === opt.value
                        ? "border-accent bg-accent-soft/30 text-accent shadow-sm"
                        : "border-line bg-card text-fg-2 hover:bg-raised"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-line/45">
            <button
              type="button"
              onClick={() => setOnboardingStep(2)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-5 py-2.5 text-xs font-semibold text-fg-2 hover:bg-raised cursor-pointer transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none"
            >
              이전으로
            </button>
            <button
              type="button"
              onClick={handleComplete}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-accent px-6 py-2.5 text-xs font-bold text-on-accent shadow-lg hover:bg-accent/90 cursor-pointer transition-[background-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
            >
              <Check size={13} aria-hidden="true" />
              이 취향으로 추천받기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
