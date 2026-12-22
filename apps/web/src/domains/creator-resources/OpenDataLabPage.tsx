import { Download, Film, Link2, Play, X } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_VIDEO_CLIPS_10,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";

import { RESOURCE_BUTTON } from "./navigation";
import {
  buildOpenDataProvidersCsv,
  matchesOpenDataAccessFilter,
  parseOpenDataAccessFilter,
  type OpenDataAccessFilter,
} from "./open-data-providers-csv";
import {
  OPEN_DATA_PURPOSE_FILTERS,
  matchesOpenDataPurpose,
  type OpenDataPurposeId,
} from "./open-data-purpose-filters";
import { resolveOpenDataRightsTier } from "./open-data-rights-tier";
import { OpenDataPurposeFilterBar } from "./OpenDataPurposeFilterBar";
import { researchSourceArtSrc, researchSourceIdentity } from "./research-source-identity";
import {
  OPEN_DATA_KEYLESS_PROVIDERS,
  OPEN_DATA_PROVIDERS,
  RESOURCE_SEARCH_CONFIG,
} from "./resource-search-config";
import { ResourceLayout } from "./ResourceLayout";
import { ResearchSourceCardCover } from "./ResearchSourceCover";
import { downloadText } from "./workspace";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { copyText } from "@/shared/lib/copy-text";
import { RESOURCE_LABELS } from "@/shared/lib/creator-resources";
import {
  getActiveI18nLocale,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const SCOPE = "domains.creator.resources.OpenDataLabPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);
const OPEN_DATA_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["open-data-lab"];
const OPEN_DATA_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[6];

function buildCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:08.000\n${title} — ${note}\n`)}`;
}

const KEYLESS = OPEN_DATA_KEYLESS_PROVIDERS;
const WORKFLOW: Record<typeof OPEN_DATA_PROVIDERS[number], string> = {
  ambientcg: "배경 재질·HDRI·3D 소품",
  vam: "복식·직물·가구 고증",
  nasa: "우주·과학·SF 장면",
  gbif: "동식물·크리처 설정",
  musicbrainz: "장면별 음악 레퍼런스",
  internetarchive: "역사 도서·잡지·영상",
  kheritage: "한국 시대·장소 고증",
  neis: "학교물 배경 설정",
  tourapi: "실제 장소 기반 장면",
  korean: "캐릭터 어휘·대사",
  smithsonian: "박물관·과학·문화유산",
  wikimedia: "백과 조회 관심 변화",
  europeana: "유럽 문화유산 횡단 검색",
  dpla: "미국 역사 자료 횡단 검색",
};

function parsePurposeParam(raw: string | null): OpenDataPurposeId {
  if (raw && OPEN_DATA_PURPOSE_FILTERS.some((item) => item.id === raw)) {
    return raw as OpenDataPurposeId;
  }
  return "all";
}

export function OpenDataLabPage() {
  useBilingualI18nRevision();
  const bt = useBilingual(SCOPE);
  const isKo = getActiveI18nLocale().startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const [copiedLink, setCopiedLink] = useState(false);
  const [showArchiveReel, setShowArchiveReel] = useState(false);
  const purpose = parsePurposeParam(searchParams.get("purpose"));
  const access = parseOpenDataAccessFilter(searchParams.get("access"));
  const commercialSafeOnly = searchParams.get("rights") === "safe";
  const query = searchParams.get("q") ?? "";
  const normalizedQuery = query.normalize("NFC").trim().toLocaleLowerCase();

  const updateFilterParams = (
    nextPurpose: OpenDataPurposeId,
    nextQuery: string,
    nextSafeOnly: boolean = commercialSafeOnly,
    nextAccess: OpenDataAccessFilter = access,
  ) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextPurpose === "all") next.delete("purpose");
        else next.set("purpose", nextPurpose);
        if (nextSafeOnly) next.set("rights", "safe");
        else next.delete("rights");
        if (nextAccess === "all") next.delete("access");
        else next.set("access", nextAccess);
        if (nextQuery.trim()) next.set("q", nextQuery);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );
  };

  const filteredProviders = OPEN_DATA_PROVIDERS.filter((provider) => {
    const isKeyless = KEYLESS.has(provider);
    const rightsTier = resolveOpenDataRightsTier(provider);
    if (!matchesOpenDataAccessFilter(isKeyless, access)) return false;
    if (!matchesOpenDataPurpose(provider, purpose, isKeyless)) return false;
    if (commercialSafeOnly && !rightsTier.commercialFastTrack) return false;
    if (!normalizedQuery) return true;
    const identity = researchSourceIdentity(provider);
    const haystack = [
      provider,
      RESOURCE_LABELS[provider],
      WORKFLOW[provider],
      rightsTier.badgeKo,
      identity.name,
      identity.tagline,
      RESOURCE_SEARCH_CONFIG[provider].intro,
    ]
      .join(" ")
      .normalize("NFC")
      .toLocaleLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const keylessCount = OPEN_DATA_PROVIDERS.filter((provider) => KEYLESS.has(provider)).length;
  const keyedCount = OPEN_DATA_PROVIDERS.filter((provider) => !KEYLESS.has(provider)).length;

  const exportCatalogCsv = () => {
    const rows = filteredProviders.map((provider) => {
      const rightsMeta = resolveOpenDataRightsTier(provider);
      const identity = researchSourceIdentity(provider);
      return {
        providerId: provider,
        providerLabel: RESOURCE_LABELS[provider],
        workflow: tx(WORKFLOW[provider]),
        keyless: KEYLESS.has(provider),
        rightsTier: rightsMeta.tier,
        commercialFastTrack: rightsMeta.commercialFastTrack,
        rightsBadge: tx(rightsMeta.badgeKo),
        tagline: identity.tagline,
        searchPath: `/research/open-data/${provider}`,
      };
    });
    downloadText(
      "toonstudio-open-data-providers.csv",
      buildOpenDataProvidersCsv(rows),
      "text/csv;charset=utf-8",
    );
  };

  const copyFilterLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/research/open-data${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const heroIdentity = researchSourceIdentity("nasa");
  const heroArt = researchSourceArtSrc(heroIdentity);
  const stats = [
    { value: keylessCount, label: tx("가입·키 없이 즉시 검색") },
    { value: keyedCount, label: tx("무료 서버 키 연결형") },
    { value: 1, label: tx("공통 출처·권리 보드") },
  ];
  const heroStage = (
    <section aria-label={tx("공개 데이터 창작실 소개")} className="relative overflow-hidden rounded-3xl border border-line bg-scrim text-on-scrim">
      {heroArt ? (
        <img
          src={heroArt}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          onError={(event) => { event.currentTarget.style.display = "none"; }}
          className="absolute inset-0 size-full object-cover motion-safe:animate-fade-up"
        />
      ) : null}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-scrim/95 via-scrim/70 to-scrim/35"
      />
      <div className="relative flex min-h-[18rem] flex-col justify-end gap-3.5 p-6 sm:min-h-[20rem] sm:p-8">
        <Link
          to="/research"
          className="inline-flex min-h-11 items-center self-start text-xs font-medium text-on-scrim/85 transition-colors hover:text-on-scrim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-scrim"
        >
          ← 리서치 데스크
        </Link>
        <p className="eyebrow text-on-scrim/80">{tx("창작자 공개 데이터")}</p>
        <h1 className="break-keep text-3xl font-bold tracking-tight text-on-scrim sm:text-4xl">{tx("공개 데이터 창작실")}</h1>
        <p className="max-w-2xl break-keep text-base leading-7 text-on-scrim/90">
          {tx("국내외 공식 공개 자료를 검색하고, 출처와 이용 범위를 보존한 채 하나의 제작 보드에 저장하세요.")}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {stats.map((stat) => (
            <span
              key={stat.label}
              className="inline-flex items-baseline gap-2 rounded-full border border-on-scrim/25 bg-scrim/70 px-3.5 py-1.5"
            >
              <span className="numeral text-lg font-bold text-on-scrim">{stat.value}</span>
              <span className="text-xs font-medium text-on-scrim/90">{stat.label}</span>
            </span>
          ))}
          <span className="ms-auto flex flex-wrap items-center gap-3">
            <span className="text-xs text-on-scrim/75">
              {tx("대표 제공처")} · {heroIdentity.name}
            </span>
            <Link
              to="/research/open-data/nasa"
              className="inline-flex min-h-11 items-center rounded-full bg-on-scrim px-4 text-sm font-bold text-scrim transition-colors hover:bg-on-scrim/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-scrim"
            >
              {tx("NASA 검색 도구 열기")}
            </Link>
          </span>
        </div>
      </div>
    </section>
  );
  return <ResourceLayout
    title={tx("공개 데이터 창작실")}
    intro={tx("국내외 공식 공개 자료를 장면·고증·대사·생물·음악·역사 자료로 검색하고, 출처와 이용 범위를 보존한 채 하나의 제작 보드에 저장하세요.")}
    heroStage={heroStage}
  >
    <AtelierPageVisualHero
      testId="open-data-lab-visual-hero"
      imageSrc={OPEN_DATA_HERO.src}
      imageAlt={bt(OPEN_DATA_HERO.altKo, OPEN_DATA_HERO.altEn)}
      eyebrow={bt(OPEN_DATA_HERO.eyebrowKo, OPEN_DATA_HERO.eyebrowEn)}
      title={bt(OPEN_DATA_HERO.titleKo, OPEN_DATA_HERO.titleEn)}
      subtitle={bt(OPEN_DATA_HERO.subtitleKo, OPEN_DATA_HERO.subtitleEn)}
      chips={OPEN_DATA_HERO.chips.map((chip) => ({
        label: bt(chip.labelKo, chip.labelEn),
        value: bt(chip.valueKo, chip.valueEn),
      }))}
      disclosureLabel={bt("직접 반입·레퍼런스 권리 기준", "Direct import vs reference rights policy")}
      disclosureCount={2}
    >
      <p className="m-0 font-semibold text-fg">{tx("검색 결과를 바로 완성 소재로 오해하지 않아요")}</p>
      <p className="m-0 leading-6 text-fg-2">
        {tx("스튜디오 직접 가져오기는 CC0가 확인된 ambientCG에만 허용해요. NASA·V&A는 안전한 미리보기를 레퍼런스 전용으로 표시하고, 나머지 제공처는 메타데이터와 원문 링크만 저장해요. 이미지·본문·음원·가사의 권리는 원 레코드에서 다시 확인해요.")}
      </p>
      {OPEN_DATA_REEL ? (
        <div className="grid gap-2 border-t border-line/70 pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
              <Film size={14} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{bt(OPEN_DATA_REEL.titleKo, OPEN_DATA_REEL.titleEn)}</span>
            </span>
            <button
              type="button"
              aria-pressed={showArchiveReel}
              onClick={() => setShowArchiveReel((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {showArchiveReel ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span>{showArchiveReel ? bt("미리보기 닫기", "Close reel") : bt("고증 모션 릴 보기", "Preview reel")}</span>
            </button>
          </div>
          {showArchiveReel ? (
            <video
              controls
              muted
              playsInline
              preload="none"
              poster={OPEN_DATA_REEL.posterSrc}
              src={OPEN_DATA_REEL.videoSrc}
              aria-label={bt(OPEN_DATA_REEL.titleKo, OPEN_DATA_REEL.titleEn)}
              className="aspect-video w-full rounded-lg border border-line object-cover"
            >
              <track
                kind="captions"
                src={buildCaptionVtt(bt(OPEN_DATA_REEL.titleKo, OPEN_DATA_REEL.titleEn), OPEN_DATA_REEL.durationLabel)}
                srcLang={isKo ? "ko" : "en"}
                label={bt("자막", "Captions")}
              />
            </video>
          ) : null}
        </div>
      ) : null}
    </AtelierPageVisualHero>
    <SurfaceTelemetryAudioHud
      testId="open-data-telemetry-hud"
      audioButtonTestId="open-data-telemetry-audio-btn"
      locale={isKo ? "ko" : "en"}
      title={bt("공개 데이터 제공처 권리·연동 분포", "Open-data provider access & rights mix")}
      summaryBadge={`${filteredProviders.length}/${OPEN_DATA_PROVIDERS.length}`}
      segments={[
        { id: "keyless", label: bt("무키 즉시 연동", "Keyless instant"), value: keylessCount, unit: bt("곳", " srcs"), tone: "good" },
        { id: "keyed", label: bt("서버 키 연동", "Server-keyed"), value: keyedCount, unit: bt("곳", " srcs"), tone: "accent" },
        { id: "matched", label: bt("조건 일치", "Filtered match"), value: filteredProviders.length, unit: bt("곳", " srcs"), tone: "cool" },
      ]}
    />
    <OpenDataPurposeFilterBar
      purpose={purpose}
      query={query}
      commercialSafeOnly={commercialSafeOnly}
      matchCount={filteredProviders.length}
      totalCount={OPEN_DATA_PROVIDERS.length}
      onSelectPurpose={(nextPurpose) => updateFilterParams(nextPurpose, query, commercialSafeOnly)}
      onToggleCommercialSafe={() => updateFilterParams(purpose, query, !commercialSafeOnly)}
      onChangeQuery={(nextQuery) => updateFilterParams(purpose, nextQuery, commercialSafeOnly)}
      onReset={() => updateFilterParams("all", "", false, "all")}
    />
    <section
      aria-label={tx("연동 방식 필터 및 카탈로그 내보내기")}
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel p-4"
    >
      <div role="group" aria-label={tx("API 연동 방식 필터")} className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={access === "all"}
          onClick={() => updateFilterParams(purpose, query, commercialSafeOnly, "all")}
          className={`${RESOURCE_BUTTON} ${access === "all" ? "border-accent bg-accent-soft font-bold" : ""}`}
        >
          {tx("전체 연동 방식")}
        </button>
        <button
          type="button"
          aria-pressed={access === "keyless"}
          onClick={() => updateFilterParams(purpose, query, commercialSafeOnly, "keyless")}
          className={`${RESOURCE_BUTTON} ${access === "keyless" ? "border-accent bg-accent-soft font-bold" : ""}`}
        >
          {`${tx("무키 즉시 연동")} (${keylessCount})`}
        </button>
        <button
          type="button"
          aria-pressed={access === "keyed"}
          onClick={() => updateFilterParams(purpose, query, commercialSafeOnly, "keyed")}
          className={`${RESOURCE_BUTTON} ${access === "keyed" ? "border-accent bg-accent-soft font-bold" : ""}`}
        >
          {`${tx("서버 키 연동")} (${keyedCount})`}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={RESOURCE_BUTTON} onClick={() => void copyFilterLink()}>
          <Link2 size={15} aria-hidden="true" />
          {copiedLink ? tx("필터 링크 복사됨") : tx("필터 링크 복사")}
        </button>
        <button
          type="button"
          className={RESOURCE_BUTTON}
          disabled={!filteredProviders.length}
          onClick={exportCatalogCsv}
        >
          <Download size={15} aria-hidden="true" />
          {tx("제공처 권리표 CSV 내보내기")}
        </button>
      </div>
    </section>
    <section aria-labelledby="open-data-providers-title">
      <h2 id="open-data-providers-title" className="sr-only">{tx("공개 데이터 제공처")}</h2>
      {filteredProviders.length === 0 ? (
        <div className="rounded-2xl border border-line bg-panel p-6 text-sm text-fg-2">
          <p className="font-bold text-fg">{tx("조건에 맞는 공개 데이터 제공처가 없어요.")}</p>
          <button
            type="button"
            onClick={() => updateFilterParams("all", "", false, "all")}
            className={`${RESOURCE_BUTTON} mt-3 bg-accent-soft`}
          >
            {tx("전체 14개 제공처 다시 보기")}
          </button>
        </div>
      ) : (
        <StaggerReveal className="grid gap-4 md:grid-cols-2" itemClassName="h-full">
        {filteredProviders.map((provider) => {
          const config = RESOURCE_SEARCH_CONFIG[provider];
          const keyless = KEYLESS.has(provider);
          const rightsMeta = resolveOpenDataRightsTier(provider);
          const identity = researchSourceIdentity(provider);
          return <article key={provider} data-rights-tier={rightsMeta.tier} className={`research-source research-source--${provider} flex h-full flex-col gap-3 rounded-2xl border border-line bg-panel p-5`}>
            <ResearchSourceCardCover identity={identity} />
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2 py-1 text-xs font-semibold ${keyless ? "border-good/30 bg-good/10" : "border-accent/30 bg-accent-soft text-accent"}`}>
                {keyless ? tx("가입·키 없음") : tx("무료 서버 키 필요")}
              </span>
              <span className={`rounded-full border px-2 py-1 text-xs font-semibold ${rightsMeta.toneClass}`}>
                {tx(rightsMeta.badgeKo)}
              </span>
              <span className="text-xs text-fg-2">{tx(WORKFLOW[provider])}</span>
            </div>
            <h3 className="text-lg font-bold">{RESOURCE_LABELS[provider]}</h3>
            <p className="flex items-center gap-2 text-sm font-semibold text-fg-2">
              <span aria-hidden="true" className="resource-source-dot" />
              {identity.tagline}
            </p>
            <p className="flex-1 text-sm leading-7 text-fg-2">{tx(config.intro)}</p>
            <Link className={`${RESOURCE_BUTTON} self-start bg-accent-soft`} to={`/research/open-data/${provider}`}>
              {tx("검색 도구 열기")}
            </Link>
          </article>;
        })}
        </StaggerReveal>
      )}
    </section>
    <section className="flex flex-wrap gap-3 rounded-2xl border border-line bg-panel p-6">
      <Link className={RESOURCE_BUTTON} to="/research">{tx("전체 저장 보드")}</Link>
      <Link className={RESOURCE_BUTTON} to="/research/material-assets">{tx("무료 소재 도감")}</Link>
      <Link className={RESOURCE_BUTTON} to="/research/open-creation">{tx("무료 창작 재료실")}</Link>
      <Link className={RESOURCE_BUTTON} to="/insights/resources">{tx("전체 제공처·연동 상태")}</Link>
    </section>
  </ResourceLayout>;
}
