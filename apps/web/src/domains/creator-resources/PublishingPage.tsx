import { QueryInput } from "@/shared/components/QueryInput";
import { ChevronDown, Download, Headphones, Link2, Play, SlidersHorizontal, Text, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import {
  buildPublishingChecklistCsv,
  filterPublishingChecklist,
  parsePublishingGroupParam,
  parsePublishingStatusParam,
  PUBLISHING_CHECKLIST,
  PUBLISHING_SHORT_LABELS,
  PUBLISHING_GROUPS,
  type PublishingChecklistGroup,
  type PublishingStatusFilter,
} from "./publishing-checklist-csv";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PublishingPlatformVisualMatrix } from "./PublishingPlatformVisualMatrix";
import { downloadText, useCreatorWorkspace } from "./workspace";
import "./resource-search.css";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import { CreatorAudioGuideDeck } from "@/domains/learn/public/creator-audio-guide-deck";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { toast } from "@/shared/lib/toast-store";
import { copyText } from "@/shared/lib/copy-text";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const SCOPE = "domains.creator.resources.PublishingPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);
const PUBLISHING_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["publishing-checklist"];
const ECOSYSTEM_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (guide) => guide.id === "guide-ecosystem-research-fandom",
);
const HERO_AUDIO_BTN =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PublishingPage() {
  useBilingualI18nRevision();
  const bt = useBilingual(SCOPE);
  const [searchParams, setSearchParams] = useSearchParams();
  const [showDetail, setShowDetail] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [showRest, setShowRest] = useState(false);
  const narrow = useMediaQuery(SCENE_NARROW);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const { workspace, update, error, ready, saving, writable } = useCreatorWorkspace();

  const groupFilter = parsePublishingGroupParam(searchParams.get("group"));
  const statusFilter = parsePublishingStatusParam(searchParams.get("status"));
  const query = searchParams.get("q") ?? "";

  const checkedSet = useMemo(() => new Set(workspace.checks), [workspace.checks]);
  const completed = PUBLISHING_CHECKLIST.filter((item) => checkedSet.has(`publish-${item.id}`)).length;
  const filteredItems = useMemo(
    () =>
      filterPublishingChecklist(PUBLISHING_CHECKLIST, checkedSet, {
        group: groupFilter,
        status: statusFilter,
        query,
      }),
    [checkedSet, groupFilter, statusFilter, query],
  );
  const isFiltered = groupFilter !== "all" || statusFilter !== "all" || query.trim().length > 0;

  const updateFilters = (patch: {
    group?: PublishingChecklistGroup | "all";
    status?: PublishingStatusFilter;
    q?: string;
  }) => {
    const nextGroup = patch.group ?? groupFilter;
    const nextStatus = patch.status ?? statusFilter;
    const nextQuery = patch.q ?? query;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextGroup === "all") next.delete("group");
        else next.set("group", nextGroup);
        if (nextStatus === "all") next.delete("status");
        else next.set("status", nextStatus);
        if (nextQuery.trim()) next.set("q", nextQuery);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );
  };

  const copyChecklistLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/research/checklist${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    toast(ok ? tx("필터 링크 복사됨") : bt("링크를 복사하지 못했어요.", "Could not copy the link."), { tone: ok ? "success" : "error" });
  };

  const exportDocument =
    `# ${tx("연재·출판 준비 체크리스트")}\n\n${tx("특정 제출처의 공식 기준이 아닙니다. 최신 안내를 별도로 확인하세요.")}\n\n` +
    PUBLISHING_CHECKLIST.map(
      (item) =>
        `- [${checkedSet.has(`publish-${item.id}`) ? "x" : " "}] ${tx(item.title)}\n  ${tx(item.detail)}`,
    ).join("\n");

  const more: readonly MoreItem[] = [
    { id: "filter", label: bt("거르기", "Filter"), icon: SlidersHorizontal, active: filterOpen, onSelect: () => setFilterOpen(!filterOpen) },
    { id: "notes", label: bt("설명 보기", "Show notes"), icon: Text, active: showDetail, onSelect: () => setShowDetail(!showDetail) },
    { id: "export-md", label: tx("체크리스트 내보내기"), icon: Download, onSelect: () => downloadText("publishing-checklist.md", exportDocument) },
    { id: "export-csv", label: tx("체크리스트 CSV 내보내기"), icon: Download, disabled: !filteredItems.length, onSelect: () => downloadText("publishing-checklist.csv", buildPublishingChecklistCsv(filteredItems, checkedSet), "text/csv;charset=utf-8") },
    { id: "copy-link", label: tx("필터 링크 복사"), icon: Link2, onSelect: () => void copyChecklistLink() },
  ];

  // 아직 못 끝낸 것 네 개(폰은 두 개)까지만 먼저 보인다. 하나를 끝내면 다음 항목이 나온다.
  const lastPending = filteredItems.filter((item) => !checkedSet.has(`publish-${item.id}`))[narrow ? 1 : 3];
  const shownItems = showRest || isFiltered || !lastPending
    ? filteredItems
    : filteredItems.slice(0, filteredItems.indexOf(lastPending) + 1);

  return (
    <ResourceLayout
      title={bt("연재 준비", "Publishing check")}
      more={more}
      intro={bt("제출 전에 놓치기 쉬운 원고·권리·규격 항목을 한눈에 점검하세요.", "Check manuscript, rights, and formatting items before submission.")}
    >
      <AtelierPageVisualHero
        testId="publishing-checklist-atelier-hero"
        imageSrc={PUBLISHING_HERO.src}
        imageAlt={bt(PUBLISHING_HERO.altKo, PUBLISHING_HERO.altEn)}
        eyebrow={bt(PUBLISHING_HERO.eyebrowKo, PUBLISHING_HERO.eyebrowEn)}
        title={bt(PUBLISHING_HERO.titleKo, PUBLISHING_HERO.titleEn)}
        subtitle={bt(PUBLISHING_HERO.subtitleKo, PUBLISHING_HERO.subtitleEn)}
        chips={PUBLISHING_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt("안내 고지 · 생태계 오디오 브리핑", "Disclaimer & ecosystem audio briefing")}
        disclosureCount={2}
      >
        <p className="m-0">
          {bt(
            "이 체크리스트는 일반적인 준비 도구이며, 특정 플랫폼의 공식 접수 기준이나 법률 자문이 아니에요. 접수 전 각 플랫폼의 최신 안내를 확인하세요.",
            "This checklist is a general preparation aid, not an official platform rulebook or legal advice. Always confirm current rules with each platform.",
          )}
        </p>
        {ECOSYSTEM_AUDIO_GUIDE ? (
          <div className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                </span>
                <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-accent">
                  {bt(ECOSYSTEM_AUDIO_GUIDE.badgeKo, ECOSYSTEM_AUDIO_GUIDE.badgeEn)}
                </span>
              </div>
              <button
                type="button"
                data-testid="publishing-hero-audio-toggle"
                aria-pressed={heroAudioOpen}
                onClick={() => setHeroAudioOpen((prev) => !prev)}
                className={`${HERO_AUDIO_BTN} ${heroAudioOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
              >
                {heroAudioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{heroAudioOpen ? bt("오디오 닫기", "Close audio") : bt("오디오 브리핑 듣기", "Listen to briefing")}</span>
              </button>
            </div>
            {heroAudioOpen ? (
              <audio
                data-testid="publishing-hero-guide-audio"
                controls
                preload="none"
                src={ECOSYSTEM_AUDIO_GUIDE.src}
                aria-label={bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={ECOSYSTEM_AUDIO_GUIDE.captionsSrc}
                  srcLang="ko"
                  label={bt("한국어 자막", "Korean captions")}
                  default
                />
              </audio>
            ) : null}
          </div>
        ) : null}
      </AtelierPageVisualHero>

      <section className="space-y-2" aria-labelledby="publishing-progress-title">
        <h2 id="publishing-progress-title" className="sr-only">
          {formatI18nTemplate(tx("준비 상태 · {v0}/{v1}"), { v0: completed, v1: PUBLISHING_CHECKLIST.length })}
        </h2>
        <span className="sr-only"><progress max={PUBLISHING_CHECKLIST.length} value={completed} aria-label={tx("출판 준비 완료 항목")} /></span>
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-raised">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(completed / PUBLISHING_CHECKLIST.length) * 100}%` }} />
          </span>
          <strong className="tabular-nums">{completed}/{PUBLISHING_CHECKLIST.length}</strong>
        </div>
      </section>

      {filterOpen || isFiltered ? (
        <details className="resource-refine" open={filterOpen} onToggle={(event) => setFilterOpen(event.currentTarget.open)}>
          <summary>{bt("거르기", "Filter")}{isFiltered ? <span className="tabular-nums text-accent">{filteredItems.length}</span> : null}<ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="grid gap-3 pb-4">
          <div role="group" aria-label={tx("점검 분류 필터")} className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={groupFilter === "all"}
              onClick={() => updateFilters({ group: "all" })}
              className={`${RESOURCE_BUTTON} ${groupFilter === "all" ? "border-accent bg-accent-soft font-bold" : ""}`}
            >
              {tx("전체 분류")}
            </button>
            {PUBLISHING_GROUPS.map((group) => (
              <button
                key={group}
                type="button"
                aria-pressed={groupFilter === group}
                onClick={() => updateFilters({ group })}
                className={`${RESOURCE_BUTTON} ${groupFilter === group ? "border-accent bg-accent-soft font-bold" : ""}`}
              >
                {tx(group)}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div role="group" aria-label={tx("점검 상태 필터")} className="flex flex-wrap gap-2">
              {(
                [
                  { id: "all", label: tx("전체 상태") },
                  { id: "pending", label: tx("미완료 항목") },
                  { id: "done", label: tx("완료 항목") },
                ] as const
              ).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={statusFilter === entry.id}
                  onClick={() => updateFilters({ status: entry.id })}
                  className={`${RESOURCE_BUTTON} ${statusFilter === entry.id ? "border-accent bg-accent-soft font-bold" : ""}`}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <QueryInput
                type="search"
                value={query}
                aria-label={tx("체크리스트 항목 검색")}
                placeholder={tx("규격, 폰트, 마감일 검색")}
                onChange={(event) => updateFilters({ q: event.target.value })}
                className={`${RESOURCE_INPUT} sm:w-60`}
              />
              {isFiltered ? (
                <button
                  type="button"
                  className={`${RESOURCE_BUTTON} shrink-0`}
                  onClick={() => updateFilters({ group: "all", status: "all", q: "" })}
                >
                  {tx("필터 초기화")}
                </button>
              ) : null}
            </div>
          </div>
          </div>
        </details>
      ) : null}

      {filteredItems.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line bg-panel p-5 text-sm text-fg-2">
          <span>{tx("선택한 조건에 해당하는 준비 항목이 없어요.")}</span>
          <button
            type="button"
            className={RESOURCE_BUTTON}
            onClick={() => updateFilters({ group: "all", status: "all", q: "" })}
          >
            {tx("전체 항목 보기")}
          </button>
        </div>
      ) : (
        <div>
        <div className="grid gap-x-8 border-t border-line md:grid-cols-2">
          {shownItems.map((item) => {
            const id = `publish-${item.id}`;
            return (
              <label
                aria-label={tx(item.title)}
                htmlFor={id}
                key={id}
                className="flex min-h-14 cursor-pointer items-start gap-3 border-b border-line py-3.5"
              >
                <input
                  id={id}
                  type="checkbox"
                  aria-describedby={`${id}-detail`}
                  className="mt-0.5 size-5 shrink-0 accent-accent"
                  checked={checkedSet.has(id)}
                  disabled={!ready || !writable || saving}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    void update((value) => ({
                      ...value,
                      checks: checked
                        ? [...new Set([...value.checks, id])]
                        : value.checks.filter((key) => key !== id),
                    }));
                  }}
                />
                <span>
                                    <span className="block font-semibold">{PUBLISHING_SHORT_LABELS[item.id] ? bt(...PUBLISHING_SHORT_LABELS[item.id]!) : tx(item.title)}</span>
                  <span id={`${id}-detail`} className={showDetail ? "mt-1 block text-sm leading-6 text-fg-2" : "sr-only"}><strong className="block text-fg">{tx(item.title)}</strong>{tx(item.detail)}</span>
                </span>
              </label>
            );
          })}
        </div>
        {shownItems.length < filteredItems.length ? (
          <button type="button" className={`${RESOURCE_BUTTON} mt-4 w-full sm:w-auto`} onClick={() => setShowRest(true)}>
            {bt(`나머지 ${filteredItems.length - shownItems.length}개`, `${filteredItems.length - shownItems.length} more`)}
          </button>
        ) : null}
        </div>
      )}

      <PageExtra>
      <SiteDisclosure title={bt("플랫폼별 규격", "Platform specs")} badge={<span className="text-sm tabular-nums text-fg-2">6</span>}>
        <PublishingPlatformVisualMatrix />
      </SiteDisclosure>

      <details
        id="publishing-audio-guides"
        data-testid="publishing-audio-guides-disclosure"
        className="rounded-2xl border border-line bg-panel"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 text-sm font-semibold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
          <span>{bt("듣고 보는 안내", "Audio and video guides")}</span>
          <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
            11
          </span>
        </summary>
        <div className="border-t border-line p-4">
          <CreatorAudioGuideDeck compact />
        </div>
      </details>
      </PageExtra>

      <LocalSaveNotice error={error} writable={writable} saving={saving} />
    </ResourceLayout>
  );
}
