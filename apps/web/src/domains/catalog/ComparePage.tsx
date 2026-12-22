import { ArrowRight, Check, Link2, Scale, Swords } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { sitePageHeaderArtFor, sitePageHeaderArtPlacementFor } from "@/domains/legal/public/site-page-header-art";
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { CompareView } from "@/shared/components/compare-view";
import { Container } from "@/shared/components/section";
import Link from "@/shared/navigation/router-link";
import {
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { cn } from "@/shared/lib/utils";

import { CompareAxisVisualRadar } from "./CompareAxisVisualRadar";

const SCOPE = "domains.catalog.ComparePage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);
const COMPARE_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["compare-works"];

const RADAR_MINI_POINTS: Record<(typeof COMPARE_RADAR_PRESETS)[number]["id"], string> = {
  "binge-retention": "12,3 20,9 17,19 8,17 6,10",
  "worldbuilding-lore": "12,4 17,10 15,18 9,19 4,9",
  "action-direction": "12,6 20,10 19,19 9,17 7,10",
  "waitfree-conversion": "12,5 18,9 16,19 6,19 5,9",
};

type CompareReaLensId =
  | "retention-completion"
  | "binge-velocity"
  | "global-simulrelease"
  | "superlike-ip-value";

type CompareReaCohortId =
  | "ep1-to-ep3"
  | "ep10-lock-in"
  | "season-finale";

const VALID_LENSES: ReadonlySet<CompareReaLensId> = new Set([
  "retention-completion",
  "binge-velocity",
  "global-simulrelease",
  "superlike-ip-value",
]);

const VALID_COHORTS: ReadonlySet<CompareReaCohortId> = new Set([
  "ep1-to-ep3",
  "ep10-lock-in",
  "season-finale",
]);

function parseCompareLens(raw: string | null): CompareReaLensId {
  return raw && VALID_LENSES.has(raw as CompareReaLensId)
    ? (raw as CompareReaLensId)
    : "retention-completion";
}

function parseCompareCohort(raw: string | null): CompareReaCohortId {
  return raw && VALID_COHORTS.has(raw as CompareReaCohortId)
    ? (raw as CompareReaCohortId)
    : "ep1-to-ep3";
}

const COMPARE_RADAR_PRESETS = Object.freeze([
  { id: "binge-retention", labelKo: "정주행 몰입·완독 중심", labelEn: "Binge & Completion Focus", detailKo: "완독률과 정주행 몰입 지표를 최상단에 올려 두 작품의 연독 흐름을 비교해요.", detailEn: "Prioritizes completion rate and binge index at the top of the comparison." },
  { id: "worldbuilding-lore", labelKo: "평점·독자 평가 중심", labelEn: "Rating & Reader Volume Focus", detailKo: "별점과 평가 수 지표를 강조해 독자 만족도와 검증 규모를 대조해요.", detailEn: "Highlights rating average and rating volume to contrast reader consensus." },
  { id: "action-direction", labelKo: "누적 조회·몰입 중심", labelEn: "Views & Engagement Focus", detailKo: "누적 조회와 정주행 몰입을 상단에 배치해 화제성과 흡입력을 비교해요.", detailEn: "Elevates total views and binge index to compare reach and pull." },
  { id: "waitfree-conversion", labelKo: "관심·완독 지속력 중심", labelEn: "Bookmarks & Retention Focus", detailKo: "관심 등록과 완독률을 중심으로 장기 구독 매력을 비교해요.", detailEn: "Focuses on bookmarks and completion rate for long-term reader retention." },
] as const);

const COMPARE_COHORT_WINDOWS = Object.freeze([
  { id: "ep1-to-10", labelKo: "초반 진입 구간", labelEn: "Early Entry Window", boostKo: "초반 몰입 비교", boostEn: "Early hook focus" },
  { id: "ep10-to-50", labelKo: "중반 연독 구간", labelEn: "Mid-Run Window", boostKo: "중반 유지 비교", boostEn: "Mid-run focus" },
  { id: "full-season", labelKo: "시즌 완독 구간", labelEn: "Full-Season Window", boostKo: "완독 정주행 비교", boostEn: "Full-season focus" },
] as const);

export function ComparePage() {
  useBilingualI18nRevision();
  const bt = useBilingual(SCOPE);
  const [searchParams, setSearchParams] = useSearchParams();
  const compareLens = parseCompareLens(searchParams.get("lens"));
  const cohortWindow = parseCompareCohort(searchParams.get("cohort"));
  const [radarPresetId, setRadarPresetId] = useState<(typeof COMPARE_RADAR_PRESETS)[number]["id"] | undefined>(undefined);
  const [cohortWindowId, setCohortWindowId] = useState<(typeof COMPARE_COHORT_WINDOWS)[number]["id"]>("ep1-to-10");
  const [shareCopied, setShareCopied] = useState<"idle" | "copied" | "unsupported">("idle");
  const activePreset = COMPARE_RADAR_PRESETS.find((item) => item.id === radarPresetId) ?? COMPARE_RADAR_PRESETS[0];
  const activeRadarCohort = COMPARE_COHORT_WINDOWS.find((item) => item.id === cohortWindowId) ?? COMPARE_COHORT_WINDOWS[0];

  const updateQueryAxis = (key: "lens" | "cohort", value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set(key, value);
    setSearchParams(next, { replace: true });
    setShareCopied("idle");
  };

  const handleCopyShareUrl = async () => {
    const shareParams = new URLSearchParams(searchParams);
    shareParams.set("lens", compareLens);
    shareParams.set("cohort", cohortWindow);
    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.toonstudio.cloud";
    const shareUrl = `${origin}/compare?${shareParams.toString()}`;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied("copied");
        return;
      } catch {
        setShareCopied("unsupported");
        return;
      }
    }
    setShareCopied("unsupported");
  };

  const lensOptions: readonly {
    id: CompareReaLensId;
    label: string;
    formula: string;
  }[] = [
    {
      id: "retention-completion",
      label: bt("완독률·잔존 구간", "Completion & Retention Cohort"),
      formula: bt(
        "네이버 웹툰·카카오페이지 회차별 완독률과 정주행 몰입 지표를 최상단에 강조해요.",
        "Highlights completion rate and binge retention metrics across Naver Webtoon & KakaoPage.",
      ),
    },
    {
      id: "binge-velocity",
      label: bt("정주행 가속도 (무료분→유료분)", "Binge Velocity (Wait-Free to Paid)"),
      formula: bt(
        "픽코마 기다무·카카오페이지 기준 정주행 몰입과 누적 조회 흐름을 우선 비교해요.",
        "Prioritizes binge momentum and view volume across Piccoma & KakaoPage formats.",
      ),
    },
    {
      id: "global-simulrelease",
      label: bt("글로벌 동시연재·DB 평점 편차", "Global Simulrelease & DB Rating Delta"),
      formula: bt(
        "애니리스트·망가업데이트 기준 별점과 평가 수 지표를 최상단에서 대조해요.",
        "Prioritizes ratings and vote volume across AniList & MangaUpdates references.",
      ),
    },
    {
      id: "superlike-ip-value",
      label: bt("관심 등록·IP 확장 잠재력", "Super Like & IP Expansion Value"),
      formula: bt(
        "타파스·네이버 웹툰 기준 관심 등록과 누적 조회 지표를 중심으로 팬덤 규모를 비교해요.",
        "Prioritizes bookmarks and cumulative views across Tapas & Naver benchmarks.",
      ),
    },
  ];

  const cohortOptions: readonly {
    id: CompareReaCohortId;
    label: string;
    detail: string;
  }[] = [
    {
      id: "ep1-to-ep3",
      label: bt("1~3화 첫인상 도입", "Ep 1–3 First-Hook Window"),
      detail: bt(
        "초기 3화 진입 인상과 초반 몰입 기준",
        "Early 3-episode hook and initial engagement window",
      ),
    },
    {
      id: "ep10-lock-in",
      label: bt("10화 유료 전환 구간", "Ep 10 Paid Lock-In Window"),
      detail: bt(
        "무료 회차 이후 계속 읽게 만드는 전환 구간 기준",
        "Free-tier boundary to continued reading conversion window",
      ),
    },
    {
      id: "season-finale",
      label: bt("시즌 완결·재열람 구간", "Season Finale & Re-Read Cohort"),
      detail: bt(
        "시즌 완독 이후 정주행 만족도와 재열람 기준",
        "Season finale binge satisfaction and re-read window",
      ),
    },
  ];

  const activeLens = lensOptions.find((item) => item.id === compareLens) ?? lensOptions[0]!;
  const activeCohort = cohortOptions.find((item) => item.id === cohortWindow) ?? cohortOptions[0]!;

  return (
    <Container size="wide" className="py-6 sm:py-10">
      <SitePageHeader
        className="mb-5 sm:mb-6"
        icon={Swords}
        eyebrow={bt("작품 비교", "COMPARE · STORY COMPARISON")}
        title={tx("두 작품, 맞대보기")}
        description={tx("고민되는 두 작품을 나란히 두고 별점, 조회, 관심, 완독률, 장르까지 비교해 보세요.")}
        art={sitePageHeaderArtFor("/compare")}
        artPlacement={sitePageHeaderArtPlacementFor("/compare")}
      />
      <SiteContextualSubNav pathnameOverride="/compare" className="mb-5" />

      <div className="mb-5">
        <AtelierPageVisualHero
          testId="compare-atelier-visual-hero"
          imageSrc={COMPARE_HERO.src}
          imageAlt={bt(COMPARE_HERO.altKo, COMPARE_HERO.altEn)}
          eyebrow={bt(COMPARE_HERO.eyebrowKo, COMPARE_HERO.eyebrowEn)}
          title={bt(COMPARE_HERO.titleKo, COMPARE_HERO.titleEn)}
          subtitle={bt(COMPARE_HERO.subtitleKo, COMPARE_HERO.subtitleEn)}
          chips={COMPARE_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("다축 지표 · 딥링크 공유 안내", "Multi-axis metrics & deep-link guide")}
          disclosureCount={2}
        >
          <p className="m-0">
            {bt(
              "고른 기준에 맞춰 아래 비교표의 핵심 지표가 최상단으로 올라가고 강조돼요.",
              "Selected criteria elevate and highlight the matching metrics in the comparison below.",
            )}
          </p>
          <p className="m-0">
            {bt(
              "작품(a·b), 비교 관점(lens), 회차 구간(cohort)이 주소에 동기화돼 그대로 공유할 수 있어요.",
              "Titles (a, b), comparison lens, and cohort window stay synced in the URL for sharing.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      <div
        data-testid="compare-tool-bridge-banner"
        className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/35 bg-card px-4 py-3 [word-break:keep-all]"
      >
        <p className="min-w-0 text-xs font-semibold text-fg sm:text-sm">
          {bt("제작 도구 7종 비교나 협업·승인 체험을 찾으셨나요?", "Looking for the 7-tool benchmark or collaboration demo?")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/compare/studio#ai-collab-compare"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-on-accent"
          >
            <span>{bt("AI 도구 대비 협업·승인 체험", "AI tools vs. collaboration demo")}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link
            href="/about/compare#ai-collab-compare"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg hover:border-line-strong"
          >
            <Scale size={14} aria-hidden="true" />
            <span>{bt("제작 도구 7종 비교", "Compare 7 tools")}</span>
          </Link>
        </div>
      </div>

      <section
        data-testid="compare-rea-multi-axis-bar"
        aria-label={bt("비교 기준과 구간 선택", "Comparison Focus & Window Controls")}
        className="mb-6 rounded-2xl border border-line bg-panel p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-fg sm:text-base [word-break:keep-all]">
              {bt("무엇을 중심으로 비교할까요?", "What would you like to prioritize?")}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="compare-copy-share-url"
              onClick={() => void handleCopyShareUrl()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/50 bg-card px-3.5 py-2 text-xs font-semibold text-accent transition-colors hover:border-accent hover:bg-accent/10 [word-break:keep-all]"
            >
              {shareCopied === "copied" ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {shareCopied === "copied"
                ? bt("비교 주소 복사됨", "Comparison link copied")
                : bt("비교 주소 복사", "Copy comparison link")}
            </button>
            {shareCopied !== "idle" ? (
              <span
                role="status"
                data-testid="compare-copy-share-feedback"
                className="text-xs font-medium text-fg-2 [word-break:keep-all]"
              >
                {shareCopied === "copied"
                  ? bt("현재 비교 조건이 포함된 주소를 복사했어요.", "Copied link with active lens and cohort.")
                  : bt("브라우저 주소창의 URL을 직접 복사해 공유할 수 있어요.", "Copy the browser address bar URL to share.")}
              </span>
            ) : null}
          </div>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-fg-2">
              {bt("비교 관점", "Comparison Analysis Lens")}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("비교 관점", "Comparison Analysis Lens")}>
              {lensOptions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`compare-rea-lens-${item.id}`}
                  aria-pressed={compareLens === item.id}
                  onClick={() => updateQueryAxis("lens", item.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                    compareLens === item.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-fg-2">
              {bt("회차별 구간", "Cohort Measurement Window")}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("회차별 구간", "Cohort Measurement Window")}>
              {cohortOptions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`compare-rea-cohort-${item.id}`}
                  aria-pressed={cohortWindow === item.id}
                  onClick={() => updateQueryAxis("cohort", item.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                    cohortWindow === item.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <CompareAxisVisualRadar
          lens={compareLens}
          cohort={cohortWindow}
          lensLabel={activeLens.label}
          cohortLabel={activeCohort.label}
        />

        <p
          data-testid="compare-rea-multi-axis-status"
          role="status"
          className="mt-3 border-t border-line/70 pt-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
        >
          <span className="font-bold text-fg">{activeLens.label}</span>
          {" · "}
          <span>{activeLens.formula}</span>
          {" | "}
          <span className="font-semibold text-accent">{activeCohort.label}</span>
          {" — "}
          <span>{activeCohort.detail}</span>
          {" ("}
          <span>
            {bt(
              "참고 플랫폼: 네이버 웹툰, 카카오페이지, 픽코마, 애니리스트, 망가업데이트, 타파스",
              "Reference platforms: Naver Webtoon, KakaoPage, Piccoma, AniList, MangaUpdates, Tapas",
            )}
          </span>
          {")"}
        </p>
      </section>

      <CompareView
        initialA={searchParams.get("a") ?? undefined}
        initialB={searchParams.get("b") ?? undefined}
        focusLens={compareLens}
        focusCohort={cohortWindow}
        radarPreset={radarPresetId}
      />

      <details className="mt-8 rounded-2xl border border-line bg-panel/60 p-4">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-fg [word-break:keep-all]">
          <span>{bt("세부 비교 가중치 프리셋 · 제작 도구 비교 바로가기", "Detailed weight presets & creative tool comparisons")}</span>
          <span className="text-xs font-medium text-fg-3">{bt("펼쳐 보기", "Expand")}</span>
        </summary>
        <div className="mt-4 space-y-4 border-t border-line/70 pt-4">
          <section
            data-testid="compare-rea-radar-synergy-bar"
            aria-label={bt("추가 지표 강조 프리셋", "Additional metric emphasis presets")}
            className="text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="font-bold text-fg">
                {bt("추가 강조 축 선택", "Additional emphasis preset")}
              </strong>
              <span data-testid="compare-rea-active-cohort-badge" className="rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-semibold text-accent">
                {bt(activeRadarCohort.boostKo, activeRadarCohort.boostEn)}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("비교 가중치 프리셋", "Comparison weight presets")}>
                {COMPARE_RADAR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={radarPresetId === preset.id}
                    data-testid={`compare-rea-preset-${preset.id}`}
                    onClick={() => setRadarPresetId((curr) => (curr === preset.id ? undefined : preset.id))}
                    className={radarPresetId === preset.id ? "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent/15 px-3 py-2 font-bold text-accent [word-break:keep-all]" : "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-fg-2 [word-break:keep-all]"}
                  >
                    <svg viewBox="0 0 24 24" width="15" height="15" className="shrink-0" aria-hidden="true">
                      <polygon
                        points="12,2 21,9 18,20 6,20 3,9"
                        fill="none"
                        stroke="currentColor"
                        strokeOpacity="0.3"
                        strokeWidth="1.3"
                      />
                      <polygon
                        points={RADAR_MINI_POINTS[preset.id]}
                        fill="currentColor"
                        fillOpacity="0.24"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>{bt(preset.labelKo, preset.labelEn)}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("회차 구간", "Episode window")}>
                {COMPARE_COHORT_WINDOWS.map((cohort) => (
                  <button
                    key={cohort.id}
                    type="button"
                    aria-pressed={cohortWindowId === cohort.id}
                    data-testid={`compare-rea-radar-cohort-${cohort.id}`}
                    onClick={() => setCohortWindowId(cohort.id)}
                    className={cohortWindowId === cohort.id ? "inline-flex min-h-11 items-center rounded-md border border-accent bg-accent px-3 py-2 text-xs font-bold text-on-accent [word-break:keep-all]" : "inline-flex min-h-11 items-center rounded-md border border-line bg-card px-3 py-2 text-xs text-fg-3 [word-break:keep-all]"}
                  >
                    {bt(cohort.labelKo, cohort.labelEn)}
                  </button>
                ))}
              </div>
            </div>
            <p data-testid="compare-rea-synergy-status" className="mt-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {bt(activePreset.detailKo, activePreset.detailEn)}
            </p>
          </section>

          <div
            data-testid="compare-showcase-color-cards"
            className="grid gap-3 border-t border-line/70 pt-4 md:grid-cols-3"
          >
            <Link
              href="/about/compare"
              className="group flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 transition-colors hover:border-accent"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Scale size={16} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="truncate text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt("제작 도구 7종 기능 비교", "Compare 7 creative tools")}
                </span>
              </div>
              <ArrowRight size={15} className="shrink-0 text-fg-3 group-hover:text-accent" aria-hidden="true" />
            </Link>

            <Link
              href="/compare/studio"
              data-testid="compare-hub-link-studio-benchmark"
              className="group flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 transition-colors hover:border-accent"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt("스튜디오 제작 도구 스펙 벤치마크", "Studio tools specification benchmark")}
                </p>
                <p className="truncate text-xs text-fg-3 [word-break:keep-all]">
                  {bt("공개 사양·브라우저 호환성 확인", "Official specs and live browser probe")}
                </p>
              </div>
              <ArrowRight size={15} className="shrink-0 text-fg-3 group-hover:text-accent" aria-hidden="true" />
            </Link>

            <Link
              href="/tech"
              data-testid="compare-hub-link-tech-showcase"
              className="group flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 transition-colors hover:border-cool"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt("웹 그래픽·렌더링 기술 쇼케이스", "Web graphics & rendering engineering showcase")}
                </p>
                <p className="truncate text-xs text-fg-3 [word-break:keep-all]">
                  {bt("WebGPU·SQLite OPFS·웹 표준 API 체험", "WebGPU, SQLite OPFS & standard Web APIs")}
                </p>
              </div>
              <ArrowRight size={15} className="shrink-0 text-fg-3 group-hover:text-cool" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </details>
    </Container>
  );
}
