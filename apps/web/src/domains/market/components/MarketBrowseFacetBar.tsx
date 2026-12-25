import {
  BookmarkPlus,
  CheckCircle2,
  Cpu,
  EyeOff,
  History,
  MinusCircle,
  ShieldCheck,
  Store,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useRef, useState } from "react";

import { useMarketFollowedCreators } from "../hooks/use-market-followed-creators";
import {
  buildMarketQuerySearchParams,
  useMarketSearchHistory,
} from "../hooks/use-market-search-history";
import {
  ENGINE_LABELS,
  isStandardMarketLicense,
  marketKindMeta,
  marketLicenseMeta,
} from "../models/market-kind";
import type { MarketResourceFamily } from "../models/market-resource-taxonomy";
import {
  MARKET_MAX_EXCLUDE_TERMS,
  MARKET_MAX_EXCLUDE_TERM_LENGTH,
  serializeExcludeTerms,
} from "../models/market-search-operators";

import type { MarketBrowseQueryValues } from "../models/market-query";
import type { MarketDisplaySortMode } from "../models/market-similar-resources";
import type {
  CreatorMarketplaceResourceEngine,
  CreatorMarketplaceResourceLicense,
  CreatorMarketplaceResourceProvenanceOrigin,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

interface MarketBrowseFacetBarProps {
  readonly query: MarketBrowseQueryValues;
  readonly selectedFamily?: MarketResourceFamily | null;
  readonly hasActiveFilters: boolean;
  readonly displaySort: MarketDisplaySortMode;
  readonly acquiredCount?: number;
  readonly onChangeDisplaySort: (mode: MarketDisplaySortMode) => void;
  readonly onPatchParams: (patch: Record<string, string | null>) => void;
  readonly onApplyPresetSearch: (searchParams: string) => void;
}

const ENGINE_OPTIONS: readonly {
  readonly value: CreatorMarketplaceResourceEngine;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { value: "canvas2d", labelKo: "Canvas 2D 호환", labelEn: "Canvas 2D" },
  { value: "webgl2", labelKo: "WebGL2 호환", labelEn: "WebGL2" },
  { value: "webgpu", labelKo: "WebGPU 호환", labelEn: "WebGPU" },
  { value: "three", labelKo: "Three.js 3D 호환", labelEn: "Three.js 3D" },
] as const;

const ORIGIN_OPTIONS: readonly {
  readonly value: CreatorMarketplaceResourceProvenanceOrigin;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { value: "original", labelKo: "창작 원본(Original)", labelEn: "Original work" },
  { value: "permissive", labelKo: "공개 라이선스(Permissive)", labelEn: "Permissive source" },
] as const;

const USAGE_SCOPE_PRESETS: readonly {
  readonly id: string;
  readonly license: CreatorMarketplaceResourceLicense;
  readonly commercial: "true" | "false";
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  {
    id: "team-open-cc0",
    license: "cc0-1.0",
    commercial: "true",
    labelKo: "팀·어시 공동 자유 (CC0)",
    labelEn: "Team & Studio Free (CC0)",
  },
  {
    id: "team-attr-ccby",
    license: "cc-by-4.0",
    commercial: "true",
    labelKo: "출처표시 팀·상업 허용 (CC BY)",
    labelEn: "Attribution Commercial OK (CC BY)",
  },
  {
    id: "toonstudio-standard",
    license: "toonstudio-standard",
    commercial: "true",
    labelKo: "ToonStudio 표준 사용권",
    labelEn: "ToonStudio Standard License",
  },
] as const;

const QUICK_WORKFLOW_TAGS = [
  "학교",
  "배경",
  "로판",
  "무협",
  "선화",
  "야경",
  "포즈",
  "말풍선",
] as const;

function facetPillClass(active: boolean): string {
  return cn(
    "inline-flex min-h-11 items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-xs font-medium transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
    active
      ? "border-accent/60 bg-accent-soft text-fg"
      : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
  );
}

/**
 * 마켓 탐색 고도화 패싯 바:
 * - 서버 연동 패싯: AI 미포함만(`containsAi=false`), 상업 연재 허용(`commercial=true`), 보유 소재 숨기기(`hideAcquired`), 사용 인원·범위 빠른 프리셋, 호환 엔진(`engine`), 출처 구분(`origin`), 빠른 태그, 제외 키워드(`exclude`)
 * - 팔로우 중인 배급자 빠른 필터 및 스토어 이동
 * - 최근 검색어 칩 & 저장한 필터 프리셋
 * - 현재 페이지 보조 정렬
 */
export function MarketBrowseFacetBar({
  query,
  selectedFamily = null,
  hasActiveFilters,
  displaySort,
  acquiredCount = 0,
  onChangeDisplaySort,
  onPatchParams,
  onApplyPresetSearch,
}: MarketBrowseFacetBarProps) {
  const t = useBilingual("MarketBrowseFacetBar");
  const { followedCreators } = useMarketFollowedCreators();
  const {
    recentSearches,
    savedPresets,
    removeRecentSearch,
    clearRecentSearches,
    saveFilterPreset,
    removeFilterPreset,
  } = useMarketSearchHistory();
  const [excludeDraft, setExcludeDraft] = useState("");
  const composingExcludeRef = useRef(false);
  const currentExcludes = query.excludeTerms ?? [];

  const addExcludeKeyword = (rawTerm: string) => {
    const nextSerialized = serializeExcludeTerms([...currentExcludes, rawTerm]);
    onPatchParams({ exclude: nextSerialized });
    setExcludeDraft("");
  };

  const removeExcludeKeyword = (termToRemove: string) => {
    const remaining = currentExcludes.filter((item) => item !== termToRemove);
    onPatchParams({ exclude: serializeExcludeTerms(remaining) });
  };

  const handleSaveCurrentPreset = () => {
    const parts: string[] = [];
    if (query.search) parts.push(`“${query.search}”`);
    if (query.kind) {
      const kindMeta = marketKindMeta(query.kind);
      parts.push(t(kindMeta.label, kindMeta.english));
    } else if (selectedFamily) {
      parts.push(t(selectedFamily.label, selectedFamily.labelEn));
    }
    if (query.containsAi === false) parts.push("No-AI");
    if (query.commercial === true) parts.push(t("상업허용", "Commercial"));
    if (query.engine) parts.push(ENGINE_LABELS[query.engine] ?? query.engine);
    if (query.tag) parts.push(`#${query.tag}`);
    if (query.license) parts.push(marketLicenseMeta(query.license).label);
    if (query.hideAcquired) parts.push(t("보유제외", "HideOwned"));
    if (query.excludeTerms && query.excludeTerms.length > 0) {
      parts.push(`-${query.excludeTerms.join(",")}`);
    }
    const label = parts.length > 0 ? parts.join(" · ") : t("사용자 맞춤 필터", "Custom filter");
    const presetQuery =
      selectedFamily && !query.kind
        ? ({ ...query, family: selectedFamily.id } as MarketBrowseQueryValues)
        : query;
    saveFilterPreset(label, presetQuery);
  };

  return (
    <section
      aria-label={t("고급 권리·호환성·발견 필터", "Advanced rights, compatibility & discovery filters")}
      data-testid="market-browse-facet-bar"
      className="mt-4 space-y-3 rounded-2xl border border-line bg-card/75 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-bold text-fg-3">
            {t("권리·AI·호환성:", "Rights & engines:")}
          </span>

          <button
            type="button"
            aria-pressed={query.containsAi === false}
            onClick={() =>
              onPatchParams({
                containsAi: query.containsAi === false ? null : "false",
              })
            }
            className={facetPillClass(query.containsAi === false)}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {t("AI 미포함만", "No-AI only")}
          </button>

          <button
            type="button"
            aria-pressed={query.commercial === true}
            onClick={() =>
              onPatchParams({
                commercial: query.commercial === true ? null : "true",
              })
            }
            className={facetPillClass(query.commercial === true)}
          >
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            {t("상업 연재 허용", "Commercial serial OK")}
          </button>

          <button
            type="button"
            aria-pressed={query.hideAcquired === true}
            onClick={() =>
              onPatchParams({
                hideAcquired: query.hideAcquired === true ? null : "true",
              })
            }
            className={facetPillClass(query.hideAcquired === true)}
          >
            <EyeOff className="size-3.5" aria-hidden="true" />
            <span>{t("보유 소재 숨기기", "Hide acquired")}</span>
            {acquiredCount > 0 ? (
              <span className="numeral tnum rounded-full bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
                {acquiredCount}
              </span>
            ) : null}
          </button>

          {ENGINE_OPTIONS.map((option) => {
            const active = query.engine === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onPatchParams({
                    engine: active ? null : option.value,
                  })
                }
                className={facetPillClass(active)}
              >
                <Cpu className="size-3" aria-hidden="true" />
                {t(option.labelKo, option.labelEn)}
              </button>
            );
          })}

          {ORIGIN_OPTIONS.map((option) => {
            const active = query.origin === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onPatchParams({
                    origin: active ? null : option.value,
                  })
                }
                className={facetPillClass(active)}
              >
                {t(option.labelKo, option.labelEn)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-fg-3">
            <span>{t("화면 정렬", "View order")}</span>
            <select
              aria-label={t("불러온 목록 보조 정렬", "Secondary sort for loaded items")}
              value={displaySort}
              onChange={(event) =>
                onChangeDisplaySort(event.target.value as MarketDisplaySortMode)
              }
              className="min-h-11 rounded-lg border border-line bg-panel px-2 text-base font-medium text-fg focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 sm:text-xs"
            >
              <option value="server">{t("서버 기본 순서", "Server order")}</option>
              <option value="relevanceBoost">{t("동의어·초성 정밀순", "Synonym & Choseong match")}</option>
              <option value="commercialSafeFirst">{t("상업 안전·No-AI 우선", "Commercial & No-AI first")}</option>
              <option value="updatedDesc">{t("최근 업데이트순", "Recently updated")}</option>
              <option value="nameAsc">{t("이름 가나다순", "Name A–Z")}</option>
              <option value="byteSizeAsc">{t("경량 패키지순", "Smallest package")}</option>
              <option value="entriesDesc">{t("구성 항목 많은 순", "Most entries")}</option>
            </select>
          </label>

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={handleSaveCurrentPreset}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/40 bg-accent-soft/40 px-2.5 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <BookmarkPlus className="size-3.5" aria-hidden="true" />
              {t("필터 프리셋 저장", "Save filter preset")}
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="group"
        aria-label={t("사용 인원 및 사용권 범위 빠른 필터", "Team seat and license scope quick filters")}
        data-testid="market-usage-scope-presets"
        className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5"
      >
        <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-fg-3">
          <Users className="size-3.5 text-accent" aria-hidden="true" />
          {t("사용 인원·권리 범위:", "Team & license scope:")}
        </span>
        {USAGE_SCOPE_PRESETS.map((preset) => {
          const licenseMatches =
            preset.license === "toonstudio-standard"
              ? isStandardMarketLicense(query.license)
              : query.license === preset.license;
          const active = licenseMatches && query.commercial === true;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`market-scope-${preset.id}`}
              aria-pressed={active}
              onClick={() =>
                onPatchParams({
                  license: active ? null : preset.license,
                  commercial: active ? null : preset.commercial,
                })
              }
              className={facetPillClass(active)}
            >
              {t(preset.labelKo, preset.labelEn)}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5">
        <span className="mr-1 text-xs font-semibold text-fg-3">
          {t("장르·작업 태그:", "Quick tags:")}
        </span>
        {QUICK_WORKFLOW_TAGS.map((tag) => {
          const active = query.tag === tag;
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={active}
              onClick={() => onPatchParams({ tag: active ? null : tag })}
              className={cn(
                "min-h-11 min-w-11 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                active
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              #{tag}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-2.5 text-xs">
        <span className="inline-flex items-center gap-1 font-semibold text-fg-3">
          <MinusCircle className="size-3.5" aria-hidden="true" />
          {t("제외 키워드:", "Exclude keywords:")}
        </span>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={excludeDraft}
            maxLength={MARKET_MAX_EXCLUDE_TERM_LENGTH}
            disabled={currentExcludes.length >= MARKET_MAX_EXCLUDE_TERMS}
            onCompositionStart={() => {
              composingExcludeRef.current = true;
            }}
            onCompositionEnd={() => {
              composingExcludeRef.current = false;
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              if (event.nativeEvent.isComposing || composingExcludeRef.current) {
                event.preventDefault();
                return;
              }
              event.preventDefault();
              if (excludeDraft.trim()) addExcludeKeyword(excludeDraft);
            }}
            onChange={(event) => setExcludeDraft(event.target.value)}
            aria-label={t("제외할 키워드 입력", "Enter keyword to exclude")}
            placeholder={t("예: 호러, 실험용 (최대 5개)", "e.g. horror, draft (max 5)")}
            className="min-h-11 w-44 rounded-lg border border-line bg-panel px-2.5 text-base text-fg placeholder:text-fg-3 focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50 sm:text-sm"
          />
          <button
            type="button"
            disabled={!excludeDraft.trim() || currentExcludes.length >= MARKET_MAX_EXCLUDE_TERMS}
            onClick={() => addExcludeKeyword(excludeDraft)}
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 font-medium text-fg-2 hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            {t("제외 추가", "Exclude")}
          </button>
        </div>
        {currentExcludes.map((term) => (
          <button
            key={term}
            type="button"
            onClick={() => removeExcludeKeyword(term)}
            aria-label={t(`제외 키워드 ${term} 해제`, `Remove excluded keyword ${term}`)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-bad/30 bg-bad/10 px-2.5 py-1 font-medium text-bad hover:bg-bad/15"
          >
            <span>-{term}</span>
            <X className="size-3" aria-hidden="true" />
          </button>
        ))}
      </div>

      {followedCreators.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5">
          <span className="mr-1 inline-flex items-center gap-1 text-xs font-bold text-fg-3">
            <Store className="size-3.5 text-accent" aria-hidden="true" />
            {t("팔로잉 배급자:", "Following:")}
          </span>
          {followedCreators.map((creator) => {
            const active = query.publisher === creator.id;
            return (
              <span
                key={creator.id}
                className="inline-flex items-center overflow-hidden rounded-full border border-line bg-panel text-xs"
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onPatchParams({ publisher: active ? null : creator.id })
                  }
                  className={cn(
                    "min-h-11 px-3 py-1 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                    active ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg",
                  )}
                >
                  {creator.name}
                </button>
                <Link
                  href={`/market/creator/${encodeURIComponent(creator.id)}`}
                  aria-label={t(`${creator.name} 스토어 이동`, `Go to ${creator.name} store`)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-line px-2.5 py-1 text-xs font-medium text-accent hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  {t("스토어", "Store")}
                </Link>
              </span>
            );
          })}
        </div>
      ) : null}

      {recentSearches.length > 0 || savedPresets.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-2.5 text-xs">
          {savedPresets.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-fg-3">{t("저장 프리셋:", "Saved presets:")}</span>
              {savedPresets.map((preset) => (
                <span
                  key={preset.id}
                  className="inline-flex items-center overflow-hidden rounded-lg border border-accent/35 bg-accent-soft/30"
                >
                  <button
                    type="button"
                    onClick={() => {
                      const params = buildMarketQuerySearchParams(preset.query);
                      const savedFamily = (preset.query as { readonly family?: unknown }).family;
                      if (typeof savedFamily === "string" && savedFamily && !params.has("kind")) {
                        params.set("family", savedFamily);
                      }
                      onApplyPresetSearch(params.toString());
                    }}
                    className="min-h-11 px-2.5 py-1 font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    aria-label={t(`${preset.name} 프리셋 삭제`, `Delete preset ${preset.name}`)}
                    onClick={() => removeFilterPreset(preset.id)}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-accent/25 px-2 py-1 text-fg-3 hover:text-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {recentSearches.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 font-bold text-fg-3">
                <History className="size-3" aria-hidden="true" />
                {t("최근 검색:", "Recent:")}
              </span>
              {recentSearches.slice(0, 6).map((term) => (
                <span
                  key={term}
                  className="inline-flex items-center overflow-hidden rounded-lg border border-line bg-panel"
                >
                  <button
                    type="button"
                    onClick={() => onPatchParams({ q: term })}
                    className="min-h-11 min-w-11 px-2.5 py-1 text-fg-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    {term}
                  </button>
                  <button
                    type="button"
                    aria-label={t(`최근 검색어 ${term} 삭제`, `Delete recent search ${term}`)}
                    onClick={() => removeRecentSearch(term)}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-line px-2 py-1 text-fg-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={clearRecentSearches}
                aria-label={t("최근 검색어 전체 지우기", "Clear all recent searches")}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-fg-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Trash2 className="size-3" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
