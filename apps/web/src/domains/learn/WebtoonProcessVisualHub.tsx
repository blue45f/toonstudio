import { ArrowRight, Compass, Layers3, Search, Users, X } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import type { ProcessGuideView } from "./webtoon-process-csv";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70";

export interface ProcessSearchEntry {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly groupLabel: string;
  readonly view: ProcessGuideView;
}

export function ProcessVisualImage({
  src,
  alt,
  width,
  height,
  className,
}: {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly className: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span aria-hidden="true" className={cn("grid place-items-center bg-raised text-fg-3", className)}>
        <Layers3 size={20} strokeWidth={1.6} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("bg-raised object-cover", className)}
    />
  );
}

const JOURNEY_CARDS: readonly {
  readonly id: "create" | "explore" | "together";
  readonly view: ProcessGuideView;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly src: string;
  readonly altKo: string;
  readonly altEn: string;
  readonly icon: typeof Compass;
}[] = [
  {
    id: "create",
    view: "onboarding",
    badgeKo: "만들기",
    badgeEn: "Create",
    titleKo: "내 제작 트랙 바로 구성",
    titleEn: "Build my starter track",
    summaryKo: "지금 가진 자료로 체크리스트를 만들고 바로 시작해요.",
    summaryEn: "Turn what you already have into a starter checklist.",
    src: "/brand/atelier-editorial/about-manuscript-start.webp",
    altKo: "햇빛이 드는 화실 책상에서 원고를 시작하는 일러스트",
    altEn: "Illustration of starting a manuscript at a sunlit desk",
    icon: Compass,
  },
  {
    id: "explore",
    view: "episode",
    badgeKo: "보기",
    badgeEn: "Explore",
    titleKo: "회차 14단계 공정 훑어보기",
    titleEn: "Preview 14 episode steps",
    summaryKo: "대본·콘티 잠금부터 선화·채색·식자·QA까지 살펴봐요.",
    summaryEn: "Browse script lock, line art, color, lettering and QA.",
    src: "/brand/atelier-editorial/about-manuscript-story.webp",
    altKo: "이야기 흐름과 장면을 정리하는 원고 보드 일러스트",
    altEn: "Illustration of arranging story flow and scenes",
    icon: Layers3,
  },
  {
    id: "together",
    view: "rolling",
    badgeKo: "함께하기",
    badgeEn: "Together",
    titleKo: "병렬 연재와 승인 게이트 맞추기",
    titleEn: "Coordinate rolling episodes",
    summaryKo: "선행 회차 버퍼와 팀 승인 기준을 한눈에 확인해요.",
    summaryEn: "Check episode buffers and team approval gates together.",
    src: "/brand/atelier-editorial/about-manuscript-together.webp",
    altKo: "여러 창작자가 함께 원고를 검토하는 화실 일러스트",
    altEn: "Illustration of creators reviewing a manuscript together",
    icon: Users,
  },
];

export function WebtoonProcessVisualHub({
  activeView,
  entries,
  onJumpToView,
}: {
  readonly activeView: ProcessGuideView;
  readonly entries: readonly ProcessSearchEntry[];
  readonly onJumpToView: (view: ProcessGuideView) => void;
}) {
  const bt = useBilingual("WebtoonProcessPage");
  const [query, setQuery] = useState("");
  const trimmed = query.trim().toLowerCase();
  const matches = trimmed
    ? entries
        .filter((entry) =>
          `${entry.label} ${entry.detail} ${entry.groupLabel} ${entry.id}`.toLowerCase().includes(trimmed),
        )
        .slice(0, 8)
    : [];

  return (
    <section aria-labelledby="process-hub-title" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="process-hub-title" className="m-0 text-lg font-bold text-fg [word-break:keep-all]">
          {bt("세 가지 여정으로 바로 이동", "Jump in through three journeys")}
        </h2>
        <span className="text-xs font-semibold text-fg-3 tabular-nums">
          {bt(`${entries.length}개 항목 검색 가능`, `${entries.length} searchable items`)}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {JOURNEY_CARDS.map((card) => {
          const active = activeView === card.view;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={active}
              onClick={() => onJumpToView(card.view)}
              className={cn(
                "flex min-h-11 flex-col overflow-hidden rounded-2xl border bg-card text-left transition-colors motion-reduce:transition-none hover:bg-raised",
                FOCUS_RING,
                active ? "border-accent bg-accent-soft/25" : "border-line",
              )}
            >
              <ProcessVisualImage
                src={card.src}
                alt={bt(card.altKo, card.altEn)}
                width={1280}
                height={720}
                className="aspect-video w-full"
              />
              <span className="flex flex-1 flex-col gap-1 p-4 [word-break:keep-all]">
                <span className="text-xs font-bold text-accent">{bt(card.badgeKo, card.badgeEn)}</span>
                <strong className="text-base font-bold text-fg">{bt(card.titleKo, card.titleEn)}</strong>
                <span className="text-xs leading-5 text-fg-2">{bt(card.summaryKo, card.summaryEn)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div role="search" aria-label={bt("공정 빠른 찾기", "Quick process finder")} className="space-y-2">
        <div className="flex min-h-11 items-center gap-2.5 rounded-xl border border-line-strong bg-canvas px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
          <Search size={18} aria-hidden="true" className="shrink-0 text-fg-3" />
          <label htmlFor="process-quick-search" className="sr-only">
            {bt("공정 단계·게이트 찾기", "Find a step or gate")}
          </label>
          <input
            id="process-quick-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
            placeholder={bt("예: 콘티 잠금, 채색, G4, 스튜디오", "e.g. storyboard lock, color, G4, studio")}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={bt("검색어 지우기", "Clear search")}
              className={cn("grid size-11 shrink-0 place-items-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg", FOCUS_RING)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {trimmed ? (
          <div className="rounded-2xl bg-panel p-3" aria-live="polite">
            <p className="m-0 mb-2 text-xs font-semibold text-fg-2 tabular-nums">
              {matches.length > 0
                ? bt(`${matches.length}개 항목을 찾았어요.`, `${matches.length} matching items.`)
                : bt("일치하는 항목이 없어요. 다른 낱말로 찾아보세요.", "No matching items. Try a different keyword.")}
            </p>
            {matches.length > 0 ? (
              <ul className="m-0 grid list-none gap-1.5 p-0 sm:grid-cols-2">
                {matches.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToView(entry.view);
                        setQuery("");
                      }}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-card px-3 py-2 text-left transition-colors motion-reduce:transition-none hover:bg-raised",
                        FOCUS_RING,
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-accent">{entry.groupLabel}</span>
                        <strong className="block break-words text-sm font-bold text-fg">{entry.label}</strong>
                        <span className="block truncate text-xs text-fg-2">{entry.detail}</span>
                      </span>
                      <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-fg-3" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
