import { Download, Headphones, Link2, Play, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import {
  buildPublishingChecklistCsv,
  filterPublishingChecklist,
  parsePublishingGroupParam,
  parsePublishingStatusParam,
  PUBLISHING_CHECKLIST,
  PUBLISHING_GROUPS,
  type PublishingChecklistGroup,
  type PublishingStatusFilter,
} from "./publishing-checklist-csv";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { PublishingPlatformVisualMatrix } from "./PublishingPlatformVisualMatrix";
import { downloadText, useCreatorWorkspace } from "./workspace";

import { CreatorAudioGuideDeck } from "@/domains/learn/public/creator-audio-guide-deck";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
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
  const [copiedLink, setCopiedLink] = useState(false);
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
    setCopiedLink(false);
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
    setCopiedLink(ok);
  };

  const exportDocument =
    `# ${tx("연재·출판 준비 체크리스트")}\n\n${tx("특정 제출처의 공식 기준이 아닙니다. 최신 안내를 별도로 확인하세요.")}\n\n` +
    PUBLISHING_CHECKLIST.map(
      (item) =>
        `- [${checkedSet.has(`publish-${item.id}`) ? "x" : " "}] ${tx(item.title)}\n  ${tx(item.detail)}`,
    ).join("\n");

  return (
    <ResourceLayout
      title={tx("연재·출판 준비실")}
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

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">
            {formatI18nTemplate(tx("준비 상태 · {v0}/{v1}"), {
              v0: completed,
              v1: PUBLISHING_CHECKLIST.length,
            })}
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={RESOURCE_BUTTON}
              onClick={() => downloadText("publishing-checklist.md", exportDocument)}
            >
              {tx("체크리스트 내보내기")}
            </button>
            <button
              type="button"
              className={RESOURCE_BUTTON}
              disabled={!filteredItems.length}
              onClick={() =>
                downloadText(
                  "publishing-checklist.csv",
                  buildPublishingChecklistCsv(filteredItems, checkedSet),
                  "text/csv;charset=utf-8",
                )
              }
            >
              <Download size={15} aria-hidden="true" />
              {tx("체크리스트 CSV 내보내기")}
            </button>
            <button type="button" className={RESOURCE_BUTTON} onClick={() => void copyChecklistLink()}>
              <Link2 size={15} aria-hidden="true" />
              {copiedLink ? tx("필터 링크 복사됨") : tx("필터 링크 복사")}
            </button>
          </div>
        </div>
        <progress
          max={PUBLISHING_CHECKLIST.length}
          value={completed}
          aria-label={tx("출판 준비 완료 항목")}
          className="h-3 w-full"
        />

        <div className="space-y-3 border-t border-line pt-4">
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
              <input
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
      </section>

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
        <div className="grid gap-4 md:grid-cols-2">
          {filteredItems.map((item) => {
            const id = `publish-${item.id}`;
            return (
              <label
                aria-label={tx(item.title)}
                htmlFor={id}
                key={id}
                className="flex min-h-11 cursor-pointer gap-4 rounded-2xl border border-line bg-panel p-5"
              >
                <input
                  id={id}
                  type="checkbox"
                  className="mt-1 size-5 shrink-0"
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
                  <span className="mb-2 block text-xs font-semibold text-accent">{tx(item.group)}</span>
                  <span className="block font-semibold leading-7">{tx(item.title)}</span>
                  <span className="mt-2 block text-sm leading-7 text-fg-2">{tx(item.detail)}</span>
                </span>
              </label>
            );
          })}
        </div>
      )}

      <PublishingPlatformVisualMatrix />

      <details
        id="publishing-audio-guides"
        data-testid="publishing-audio-guides-disclosure"
        className="rounded-2xl border border-line bg-panel"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 text-sm font-semibold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
          <span>{bt("출고 전 오디오 브리핑 · 연출 스터디", "Pre-Export Audio Briefings & Motion Studies")}</span>
          <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
            {bt("오디오 4+2 · 영상 5", "4+2 audio · 5 clips")}
          </span>
        </summary>
        <div className="border-t border-line p-4">
          <CreatorAudioGuideDeck compact />
        </div>
      </details>

      <LocalSaveNotice error={error} writable={writable} saving={saving} />
    </ResourceLayout>
  );
}
