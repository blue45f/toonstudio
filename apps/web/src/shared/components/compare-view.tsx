import { restStatusText } from "../rest-status-i18n";
import { apiFetch } from "@/platform/api";
import { Swords, ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { ActionableEmptyState } from "./ActionableEmptyState";
import { METRICS } from "./compare-view-constants";
import { Picker } from "./compare-view-picker";
import { LoadErrorLine } from "./feedback/load-error-line";
import { GenreChip } from "./ui/chip";
import { GenreSpectrum } from "./ui/spectrum-bar";

import type { Title } from "@/shared/lib/types";

import { computeCompareVerdict } from "@/shared/lib/compare-verdict";
import { ratingIsEstimated, statsAreEstimated } from "@/shared/lib/estimate";
import { STATUS_LABEL } from "@/shared/lib/taxonomy";
import { buildThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("compare-view", ko, en);

// 정적 모드의 목록 응답(/api/titles)은 경량 카드(보러가기 URL·시놉시스 원문·평점분포 생략)라,
// 비교 대상으로 확정된 작품은 상세 엔드포인트로 풀 데이터를 보강한다(요금 매트릭스의 '이동' 링크,
// 시놉시스 원문). API 폴백 모드에서도 같은 shape 의 title 을 돌려주므로 무해한 중복 보강이다.
function useHydratedPick(set: Dispatch<SetStateAction<Title | null>>) {
  return useCallback(
    (picked: Title | null) => {
      set(picked);
      if (!picked) return;
      apiFetch(`/api/titles/${encodeURIComponent(picked.slug)}`, { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ title?: Title }>) : null))
        .then((detail) => {
          if (!detail?.title) return;
          set((current) => (current && current.id === picked.id ? { ...current, ...detail.title } : current));
        })
        .catch(() => {
          // 보강 실패 시 경량 카드 그대로 사용(링크만 생략됨)
        });
    },
    [set]
  );
}

export type CompareFocusLens =
  | "retention-completion"
  | "binge-velocity"
  | "global-simulrelease"
  | "superlike-ip-value";

export type CompareFocusCohort = "ep1-to-ep3" | "ep10-lock-in" | "season-finale";

export type CompareRadarPreset =
  | "binge-retention"
  | "worldbuilding-lore"
  | "action-direction"
  | "waitfree-conversion";

const LENS_PRIORITY_METRICS: Readonly<Record<CompareFocusLens, readonly string[]>> = {
  "retention-completion": ["완독률", "정주행 몰입"],
  "binge-velocity": ["정주행 몰입", "누적 조회"],
  "global-simulrelease": ["별점", "평가 수"],
  "superlike-ip-value": ["관심", "누적 조회"],
};

const RADAR_PRIORITY_METRICS: Readonly<Record<CompareRadarPreset, readonly string[]>> = {
  "binge-retention": ["완독률", "정주행 몰입"],
  "worldbuilding-lore": ["별점", "평가 수"],
  "action-direction": ["누적 조회", "정주행 몰입"],
  "waitfree-conversion": ["관심", "완독률"],
};

const COHORT_FOCUS_LABEL: Readonly<Record<CompareFocusCohort, string>> = {
  "ep1-to-ep3": "1~3화 첫인상 훅 기준",
  "ep10-lock-in": "10화 전환 구간 기준",
  "season-finale": "시즌 완독·정주행 기준",
};

export function CompareView({
  initialA,
  initialB,
  focusLens = "retention-completion",
  focusCohort = "ep1-to-ep3",
  radarPreset,
  onReadyChange,
}: {
  initialA?: string;
  initialB?: string;
  focusLens?: CompareFocusLens;
  focusCohort?: CompareFocusCohort;
  radarPreset?: CompareRadarPreset;
  /** 두 작품이 모두 채워졌는지 알린다. 비교 기준은 그때부터 뜻이 있다. */
  onReadyChange?: (ready: boolean) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [popularPair, setPopularPair] = useState<readonly Title[]>([]);
  const [a, setA] = useState<Title | null>(null);
  const [b, setB] = useState<Title | null>(null);
  const pickA = useHydratedPick(setA);
  const pickB = useHydratedPick(setB);
  // 비교 두 작품 중 하나라도 합성 지표(카카오웹툰·웹소설)면 우열 강조를 끈다(추정값으로 우열 판정 방지)
  const eitherEstimated = !!a && !!b && (statsAreEstimated(a) || statsAreEstimated(b));
  const highlightedLabels = new Set<string>([
    ...LENS_PRIORITY_METRICS[focusLens],
    ...(radarPreset ? RADAR_PRIORITY_METRICS[radarPreset] : []),
  ]);
  const orderedMetrics = [...METRICS].sort((left, right) => {
    const leftFocus = highlightedLabels.has(left.label) ? 0 : 1;
    const rightFocus = highlightedLabels.has(right.label) ? 0 : 1;
    return leftFocus - rightFocus;
  });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);

    async function loadInitial() {
      const ids = [initialA, initialB].filter(Boolean).join(",");
      const [exact, popular] = await Promise.all([
        ids
          ? apiFetch(`/api/titles?ids=${encodeURIComponent(ids)}`, {
              cache: "no-store",
              signal: controller.signal,
            }).then((res) => (res.ok ? res.json() : { items: [] }))
          : Promise.resolve({ items: [] }),
        apiFetch("/api/titles?sort=popular&limit=8", {
          cache: "no-store",
          signal: controller.signal,
        }).then((res) => (res.ok ? res.json() : { items: [] })),
      ]);

      const exactItems = (exact.items ?? []) as Title[];
      const popularItems = (popular.items ?? []) as Title[];
      setPopularPair(popularItems.slice(0, 2));
      const pickExact = (value?: string) =>
        value ? exactItems.find((t) => t.id === value || t.slug === value) ?? null : null;
      const first = pickExact(initialA) ?? popularItems[0] ?? null;
      const second =
        pickExact(initialB) ??
        popularItems.find((t) => t.id !== first?.id) ??
        exactItems.find((t) => t.id !== first?.id) ??
        null;

      pickA(first);
      pickB(second);
      // 어떤 작품도 채우지 못했다면(목록 fetch 실패·빈 카탈로그) 미선택과 구분해 오류로 표시한다.
      if (!first && !second) setLoadFailed(true);
      setLoading(false);
    }

    loadInitial().catch((error) => {
      if ((error as Error).name !== "AbortError") {
        setA(null);
        setB(null);
        setLoadFailed(true);
        setLoading(false);
      }
    });

    return () => {
      controller.abort();
    };
  }, [initialA, initialB, pickA, pickB, attempt]);

  const ready = Boolean(a && b);
  const nothingLoaded = loadFailed && !a && !b;
  useEffect(() => {
    onReadyChange?.(ready);
  }, [onReadyChange, ready]);

  const fillExamplePair = useCallback(() => {
    if (popularPair.length < 2) return;
    pickA(popularPair[0] ?? null);
    pickB(popularPair[1] ?? null);
  }, [popularPair, pickA, pickB]);

  if (loading) {
    return (
      <div
        className="grid grid-cols-1 gap-6 sm:grid-cols-[1fr_auto_1fr]"
        role="status"
        aria-label={restStatusText("rest.status.compare.loading", "작품 비교 불러오는 중")}
      >
        <div className="skeleton aspect-[3/4] rounded-2xl" />
        {/* 스피너 대신 스켈레톤 'VS' 칩 — 양옆 표지와 톤을 맞춰 로딩 상태를 일관되게(DESIGN.md). */}
        <div className="hidden items-center justify-center sm:flex">
          <span className="skeleton size-12 rounded-full" />
        </div>
        <div className="skeleton aspect-[3/4] rounded-2xl" />
      </div>
    );
  }

  const creatorSeedTitle = a && b ? (computeCompareVerdict(a, b).winner === "b" ? b : a) : null;
  const remixBlueprint = creatorSeedTitle
    ? buildThreeCutRemixBlueprint({ slug: creatorSeedTitle.slug, genres: creatorSeedTitle.genres })
    : null;

  return (
    <motion.div
      initial={false}
      animate={{ y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      data-compare-focus-lens={focusLens}
      data-compare-focus-cohort={focusCohort}
      className="flex flex-col gap-8"
    >
      {nothingLoaded ? (
        <LoadErrorLine
          title={restStatusText("rest.status.compare.loadFailed", "작품 목록을 불러오지 못했어요.")}
          detail={restStatusText("rest.status.compare.loadFailedMessage", "네트워크 상태를 확인한 뒤 다시 시도해 주세요. 작품을 아직 고르지 않은 상태와는 다른, 불러오기 실패 상태예요.")}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      ) : null}
      <section aria-label={bi("비교할 작품 선택", "Choose works to compare")} className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-[1fr_auto_1fr] sm:gap-6">
        <Picker place={1} value={a} onPick={pickA} onClear={() => setA(null)} />
        <div className={cn("group mx-auto grid size-11 shrink-0 rotate-90 place-items-center rounded-full border border-accent/40 bg-accent-soft text-accent shadow-[0_0_12px_var(--color-accent-soft)] transition-[background-color,border-color,color,transform] duration-200 hover:scale-105 hover:bg-accent hover:text-on-accent motion-reduce:transition-none motion-reduce:transform-none sm:mx-0 sm:rotate-0 sm:hover:rotate-6", (a || b) && "sm:mt-16")}>
          <Swords size={18} aria-hidden="true" />
        </div>
        <Picker place={2} value={b} onPick={pickB} onClear={() => setB(null)} />
      </section>

      {nothingLoaded || (a && b) ? null : (
        <ActionableEmptyState
          icon={Swords}
          art="search"
          title={bi("두 작품을 골라 비교해요", "Pick two titles to compare side by side")}
          description={bi("별점·조회·완독률과 볼 수 있는 곳을 나란히 보여 줘요.", "See ratings, views, completion and where to read, side by side.")}
          primary={{ href: "/discover", label: bi("작품 찾으러 가기", "Find titles") }}
        >
          {popularPair.length >= 2 ? (
            <button
              type="button"
              onClick={fillExamplePair}
              className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 hover:border-accent/50 hover:text-accent"
            >
              {bi("인기 작품으로 예시 비교 채우기", "Fill with popular titles")}
            </button>
          ) : null}
        </ActionableEmptyState>
      )}

      {a && b && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: reduceMotion ? 0 : 0.3 }}
          className="space-y-6"
        >
          <h2 className="sr-only">{bi("비교 결과", "Comparison result")}</h2>
          {/* 종합 우세 판정 — 추정값이 끼면 우열을 가리지 않는다(별점·조회 보정값 보호) */}
          {!eitherEstimated && <VerdictBanner a={a} b={b} />}

          {/* 주요 수치 대조 패널 */}
          <div className="overflow-hidden rounded-2xl border border-line bg-panel p-2 sm:p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-2">
              <h3 className="text-xs font-bold text-fg-3 uppercase tracking-wider">주요 지표 비교분석</h3>
              <span data-testid="compare-active-focus-badge" className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent break-keep">
                {COHORT_FOCUS_LABEL[focusCohort]} · {[...highlightedLabels].join(" · ")} 우선
              </span>
            </div>
            <div className="space-y-3">
              {orderedMetrics.map((m, i) => {
                const va = m.get(a);
                const vb = m.get(b);
                const isFocused = highlightedLabels.has(m.label);
                const aWin = m.better === "high" && va > vb && !eitherEstimated;
                const bWin = m.better === "high" && vb > va && !eitherEstimated;
                const metricEstimated = (target: Title) =>
                  (m.label === "별점" ? ratingIsEstimated(target) : statsAreEstimated(target));
                const aEst = !!m.estimable && metricEstimated(a);
                const bEst = !!m.estimable && metricEstimated(b);

                let pctA: number;
                let pctB: number;
                if (m.label === "별점") {
                  pctA = (va / 5) * 100;
                  pctB = (vb / 5) * 100;
                } else {
                  const sum = va + vb;
                  pctA = sum > 0 ? (va / sum) * 100 : 0;
                  pctB = sum > 0 ? (vb / sum) * 100 : 0;
                }

                return (
                  <div
                    key={m.label}
                    data-metric-label={m.label}
                    data-metric-focused={isFocused ? "true" : "false"}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl p-3 transition-colors hover:bg-card/45",
                      isFocused
                        ? "bg-accent-soft/25 ring-1 ring-accent/35"
                        : i % 2 === 1 && "bg-card/20",
                    )}
                  >
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
                      <div className={cn("min-w-0 truncate text-right numeral text-base font-bold transition-colors duration-150 motion-reduce:transition-none sm:text-xl", aWin ? "text-accent" : "text-fg-2")}>
                        {aEst && <span className="text-fg-3" aria-hidden>≈</span>}
                        {m.fmt(va)}
                      </div>

                      <div className="w-20 text-center text-xs font-semibold text-fg-3 sm:w-28 break-keep">
                        <span className={isFocused ? "text-accent" : undefined}>{m.label}</span>
                      </div>

                      <div className={cn("min-w-0 truncate text-left numeral text-base font-bold transition-colors duration-150 motion-reduce:transition-none sm:text-xl", bWin ? "text-accent" : "text-fg-2")}>
                        {bEst && <span className="text-fg-3" aria-hidden>≈</span>}
                        {m.fmt(vb)}
                      </div>
                    </div>

                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-line/20 px-2.5 sm:px-6">
                      <div className="flex w-full h-full gap-0.5">
                        <div className="flex justify-end flex-1">
                          <div
                            className={cn(
                              "h-full rounded-l-full transition-[width,background-color] duration-300 origin-right motion-reduce:transition-none",
                              aWin ? "bg-accent" : "bg-fg-3/50"
                            )}
                            style={{ width: `${pctA}%` }}
                          />
                        </div>
                        <div className="w-1 bg-transparent" />
                        <div className="flex justify-start flex-1">
                          <div
                            className={cn(
                              "h-full rounded-r-full transition-[width,background-color] duration-300 origin-left motion-reduce:transition-none",
                              bWin ? "bg-accent" : "bg-fg-3/50"
                            )}
                            style={{ width: `${pctB}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {eitherEstimated && (
            <p className="text-center text-xs text-fg-3 leading-relaxed break-keep">
              * 비교 작품 중 카카오웹툰·웹소설은 별점·조회 등이 보정된 추정값이라 우열 그래프 표시를 생략했어요.
            </p>
          )}

          {remixBlueprint && creatorSeedTitle ? (
            <div
              data-testid="compare-creator-bridge-cta"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/35 bg-accent-soft/30 px-4 py-3.5"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-fg break-keep">
                  「{creatorSeedTitle.title}」 연출 호흡으로 내 3컷 시작하기
                </p>
                <p className="mt-0.5 text-xs text-fg-2 break-keep">
                  {remixBlueprint.templateNameKo} · {remixBlueprint.panels.map((p) => `${p.index}. ${p.roleKo}`).join(" → ")}
                </p>
              </div>
              <Link
                href={remixBlueprint.studioLaunchHref}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-2"
              >
                <span>3컷 템플릿으로 시작</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          ) : null}

          {/* 에디토리얼 요약 및 플랫폼 가용성 가격 비교 표 */}
          <div className="grid gap-6 md:grid-cols-2">
            {/* 작품 A 디테일 */}
            <div className="rounded-2xl border border-line bg-card/30 p-3.5 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-line/45 pb-3">
                <span className="text-xs font-bold text-accent">작품 A</span>
                <span className="text-xs text-fg-3">{STATUS_LABEL[a.status]}</span>
              </div>
              <CompareExtra t={a} align="left" />
              <ComparePlatformPrice t={a} />
            </div>

            {/* 작품 B 디테일 */}
            <div className="rounded-2xl border border-line bg-card/30 p-3.5 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-line/45 pb-3">
                <span className="text-xs font-bold text-accent">작품 B</span>
                <span className="text-xs text-fg-3">{STATUS_LABEL[b.status]}</span>
              </div>
              <CompareExtra t={b} align="left" />
              <ComparePlatformPrice t={b} />
            </div>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

function VerdictBanner({ a, b }: { a: Title; b: Title }) {
  const verdict = computeCompareVerdict(a, b);
  if (verdict.total === 0) return null;

  const tie = verdict.winner === "tie";
  const winnerTitle = verdict.winner === "a" ? a : verdict.winner === "b" ? b : null;
  const winnerWins = verdict.winner === "a" ? verdict.aWins : verdict.bWins;
  const loserWins = verdict.winner === "a" ? verdict.bWins : verdict.aWins;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/35 bg-accent-soft/40 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="eyebrow text-accent">종합 우세</p>
        {tie ? (
          <p className="mt-1 text-pretty text-sm font-semibold text-fg">
            막상막하예요 — 주요 지표 {verdict.total}개가 {verdict.aWins} : {verdict.bWins}로 팽팽해요.
          </p>
        ) : (
          <p className="mt-1 text-pretty text-sm font-semibold text-fg">
            <span className="text-accent">{winnerTitle?.title}</span>
            {resolveJosa("이(가)", winnerTitle?.title)} 주요 지표 {verdict.total}개 중{" "}
            <span className="numeral">{winnerWins}</span>개에서 앞서요
            <span className="font-normal text-fg-3">
              {" "}
              ({winnerWins} : {loserWins}
              {verdict.ties > 0 ? `, 무승부 ${verdict.ties}` : ""})
            </span>
            .
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        {(verdict.winner === "b" ? verdict.bLabels : verdict.aLabels).slice(0, 4).map((label) => (
          <span
            key={`w-${label}`}
            className="rounded-full border border-accent/40 bg-card/60 px-2.5 py-0.5 text-xs font-medium text-accent"
          >
            {label} 우세
          </span>
        ))}
      </div>
    </div>
  );
}

const PLATFORM_NAMES: Record<string, string> = {
  "naver-webtoon": "네이버웹툰",
  "naver-series": "네이버시리즈",
  "kakao-webtoon": "카카오웹툰",
  "kakao-page": "카카오페이지",
  lezhin: "레진코믹스",
  ridi: "리디북스",
  munpia: "문피아",
  joara: "조아라",
  novelpia: "노벨피아",
  bomtoon: "봄툰",
  toptoon: "탑툰",
  toomics: "투믹스",
  kyobo: "교보문고",
  yes24: "예스24",
  postype: "포스타입",
  mrblue: "미스터블루",
  bookcube: "북큐브",
  onestory: "원스토리",
};

const PRICING_BADGES: Record<string, { label: string; className: string }> = {
  free: { label: "무료 연재", className: "border-good/30 bg-good/10 text-good" },
  "wait-free": { label: "기다무 무료", className: "border-accent/30 bg-accent-soft/40 text-accent" },
  paid: { label: "유료 소장/대여", className: "border-line-strong bg-canvas/60 text-fg-2" },
};

function ComparePlatformPrice({ t }: { t: Title }) {
  return (
    <div className="rounded-xl bg-panel/60 p-3 space-y-2">
      <p className="text-xs font-bold text-fg-3 uppercase tracking-wider mb-2">어디서 봐 (요금 매트릭스)</p>
      <div className="divide-y divide-line/35">
        {t.availability.map((av) => {
          const platName = PLATFORM_NAMES[av.platformId] ?? av.platformId;
          const badge = PRICING_BADGES[av.pricing] ?? { label: av.pricing, className: "border-line bg-card" };
          return (
            <div key={av.platformId} className="flex flex-wrap items-center justify-between gap-1.5 min-w-0 py-1.5 first:pt-0 last:pb-0 text-xs">
              <span className="font-semibold text-fg">{platName}</span>
              <div className="flex items-center gap-2">
                <span className={cn("rounded border px-1.5 py-0.5 text-xs font-medium uppercase tracking-wide", badge.className)}>
                  {badge.label}
                </span>
                {av.url && (
                  <a
                    href={`/api/go/${av.platformId}?to=${encodeURIComponent(av.url)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-0.5 px-1.5 text-xs text-fg-2 hover:text-accent font-semibold transition-colors"
                  >
                    이동 <ArrowRight size={10} aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CompareExtra({ t, align }: { t: Title; align: "left" | "right" }) {
  return (
    <div className={cn("flex flex-col gap-3", align === "right" ? "items-end" : "items-start")}>
      <GenreSpectrum genres={t.genres} height={5} />
      <div className={cn("flex flex-wrap gap-1.5", align === "right" && "justify-end")}>
        {t.genres.map((g) => (
          <GenreChip key={g} genre={g} size="sm" />
        ))}
      </div>
      <p className="text-xs text-fg-3 leading-relaxed mt-1 line-clamp-3 break-keep">
        {t.synopsis}
      </p>
      <div className="w-full pt-1">
        <Link href={`/title/${t.slug}`} className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-accent hover:text-accent-2 transition-colors">
          작품 상세 정보 바로가기 <ArrowRight size={12} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
