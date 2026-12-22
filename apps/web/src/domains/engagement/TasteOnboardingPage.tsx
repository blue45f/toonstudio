import { engagementStatusText } from "./engagement-status-i18n";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { apiFetch } from "@/platform/api";
import { ArrowLeft, ArrowRight, Download, RotateCcw, Search, ShieldCheck, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ContentIntensity } from "./engagement-model";
import { useEngagement, useEngagementHydrated } from "./engagement-store";
import { TasteSpectrumBar } from "./taste-spectrum-bar";
import {
  buildTasteSpectrumCsv,
  type TasteFormat,
  type TasteStatus,
} from "./taste-spectrum-csv";

import type { Title } from "@/shared/lib/types";

import { MiniPoster } from "@/shared/components/rank-row";
import { ONBOARDING_GENRES } from "@/shared/components/recommend-view-types";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { PageIntro } from "@/shared/components/page-intro";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { genreColor, genreTint } from "@/shared/lib/genre-color";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const TASTE_CODES_STORAGE_KEY = "toonstudio:taste-codes:v1";

const AVOID_TAGS = ["폭력", "피폐", "고어", "공포", "괴롭힘", "자해", "성적폭력", "집착"] as const;

const TASTE_CODE_OPTIONS = [
  { id: "regression", label: "회귀·환생", keywords: ["회귀", "환생", "빙의"] },
  { id: "catharsis", label: "빠른 사이다", keywords: ["사이다", "먼치킨", "복수"] },
  { id: "healing", label: "힐링·다정", keywords: ["힐링", "일상", "치유"] },
  { id: "academy", label: "아카데미·성장", keywords: ["아카데미", "학원", "성장"] },
  { id: "mystery", label: "치밀한 두뇌전", keywords: ["추리", "미스터리", "두뇌"] },
] as const;

const TASTE_QUICK_PRESETS = [
  { id: "fantasy-action", testId: "taste-preset-fantasy-action", label: "판타지·액션 사이다", genres: ["판타지", "액션"], codes: ["regression", "catharsis"] },
  { id: "romance-drama", testId: "taste-preset-romance-drama", label: "로맨스·로판 감성", genres: ["로맨스", "로판", "드라마"], codes: ["healing"] },
  { id: "healing", testId: "taste-preset-healing", label: "드라마·코미디 힐링", genres: ["드라마", "코미디"], codes: ["healing", "academy"] },
] as const;

const INTENSITY: readonly {
  value: ContentIntensity;
  label: string;
  description: string;
}[] = [
  { value: "gentle", label: "편안하게", description: "전체·12세 작품을 우선해요." },
  { value: "balanced", label: "균형 있게", description: "19세 작품은 추천에서 제외해요." },
  { value: "unrestricted", label: "제한 없음", description: "연령 필터는 적용하지 않아요." },
];

const FORMAT_OPTIONS = [
  { value: "all", label: "웹툰 & 웹소설" },
  { value: "webtoon", label: "웹툰만" },
  { value: "webnovel", label: "웹소설만" },
] as const;

const STATUS_OPTIONS = [
  { value: "all", label: "전체 상태" },
  { value: "completed", label: "정주행 완결작" },
  { value: "ongoing", label: "실시간 연재작" },
] as const;

const STEPS = [
  { id: 1, label: "장르" },
  { id: 2, label: "감상 강도" },
  { id: 3, label: "회피 태그" },
  { id: 4, label: "완료" },
] as const;

export type { TasteSpectrumCsvInput } from "./taste-spectrum-csv";

export function TasteOnboardingPage() {
  useDocumentTitle("취향 스펙트럼 만들기");
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const navigate = useNavigate();
  const setRating = useApp((state) => state.setRating);
  const setRead = useApp((state) => state.setRead);
  const existing = useEngagement((state) => state.tastePreferences);
  const setTastePreferences = useEngagement((state) => state.setTastePreferences);
  const hydrated = useEngagementHydrated();
  const [popular, setPopular] = useState<Title[]>([]);
  const [popularQuery, setPopularQuery] = useState("");
  const [step, setStep] = useState(1);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([...(existing?.genres ?? [])]);
  const [selectedCodes, setSelectedCodes] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(TASTE_CODES_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  });
  const [selectedTitles, setSelectedTitles] = useState<string[]>([...(existing?.selectedTitleIds ?? [])]);
  const [selectedFormat, setSelectedFormat] = useState<TasteFormat>(existing?.format ?? "all");
  const [selectedStatus, setSelectedStatus] = useState<TasteStatus>(existing?.status ?? "all");
  const [avoidTags, setAvoidTags] = useState<string[]>([...(existing?.avoidTags ?? [])]);
  const [contentIntensity, setContentIntensity] = useState<ContentIntensity>(existing?.contentIntensity ?? "balanced");
  const formTouchedRef = useRef(false);
  useEffect(() => {
    if (!hydrated || formTouchedRef.current || !existing) return;
    setSelectedGenres([...existing.genres]);
    setSelectedTitles([...existing.selectedTitleIds]);
    setSelectedFormat(existing.format);
    setSelectedStatus(existing.status);
    setAvoidTags([...existing.avoidTags]);
    setContentIntensity(existing.contentIntensity);
  }, [hydrated, existing]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadTick, setLoadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void apiFetch("/api/titles?sort=popular&limit=12", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("popular titles unavailable");
        const payload = await response.json() as { items?: Title[] };
        setPopular(Array.isArray(payload.items) ? payload.items : []);
        setError(false);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if ((cause as Error)?.name !== "AbortError") {
          setError(true);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [loadTick]);

  const filteredPopular = useMemo(() => {
    const q = popularQuery.trim().toLowerCase();
    if (!q) return popular.slice(0, 12);
    return popular
      .filter((title) =>
        `${title.title} ${title.author} ${title.genres.join(" ")}`.toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [popular, popularQuery]);

  const recommendedTitles = useMemo(() => {
    const codeKeywords = TASTE_CODE_OPTIONS.filter((opt) => selectedCodes.includes(opt.id))
      .flatMap((opt) => opt.keywords);
    // 연령·회피 태그는 안전 조건이라 폴백에서도 절대 풀지 않는다. 형식·상태만 완화한다.
    const passesSafety = (title: Title): boolean => {
      if (contentIntensity === "gentle" && (title.ageRating === "19" || title.ageRating === "15")) {
        return false;
      }
      if (contentIntensity === "balanced" && title.ageRating === "19") {
        return false;
      }
      if (avoidTags.length > 0) {
        const tagSet = new Set(title.tags.map((tag) => tag.toLowerCase()));
        if (avoidTags.some((avoid) => tagSet.has(avoid.toLowerCase()))) return false;
      }
      return true;
    };
    const eligible = popular.filter((title) => {
      if (selectedFormat !== "all" && title.type !== selectedFormat) return false;
      if (selectedStatus !== "all" && title.status !== selectedStatus) return false;
      return passesSafety(title);
    });
    const pool = eligible.length > 0 ? eligible : popular.filter(passesSafety);
    const score = (title: Title): number => {
      let pts = 0;
      if (title.genres.some((genre) => selectedGenres.includes(genre))) pts += 10;
      if (codeKeywords.length > 0) {
        const hay = `${title.title} ${title.synopsis} ${title.tags.join(" ")}`.toLowerCase();
        if (codeKeywords.some((kw) => hay.includes(kw.toLowerCase()))) pts += 5;
      }
      return pts;
    };
    const matched = pool.filter((title) => score(title) > 0).sort((a, b) => score(b) - score(a));
    const rest = pool.filter((title) => score(title) === 0);
    return { matched: matched.length, titles: [...matched, ...rest].slice(0, 3) };
  }, [avoidTags, contentIntensity, popular, selectedCodes, selectedFormat, selectedGenres, selectedStatus]);

  const touch = () => {
    formTouchedRef.current = true;
  };

  const applyPreset = (genres: readonly string[], codes: readonly string[]) => {
    touch();
    const validGenres = ONBOARDING_GENRES.filter((genre) => genres.includes(genre));
    setSelectedGenres(validGenres.length >= 2 ? [...validGenres] : ONBOARDING_GENRES.slice(0, 2));
    setSelectedCodes([...codes]);
  };

  const resetSelections = () => {
    touch();
    setSelectedGenres([]);
    setSelectedCodes([]);
    setSelectedTitles([]);
    setPopularQuery("");
  };

  const exportTasteCsv = () => {
    const nowIso = new Date().toISOString();
    const csv = buildTasteSpectrumCsv({
      exportedAt: nowIso,
      genres: selectedGenres,
      codes: selectedCodes,
      contentIntensity,
      format: selectedFormat,
      status: selectedStatus,
      avoidTags,
      selectedTitleIds: selectedTitles,
      recommendedTitles: recommendedTitles.titles.map((item) => ({
        id: item.id,
        title: item.title,
        author: item.author,
        genres: item.genres,
      })),
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-taste-spectrum-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const complete = () => {
    for (const titleId of selectedTitles) {
      setRating(titleId, 5);
      setRead(titleId, "done");
    }
    setTastePreferences({
      genres: selectedGenres,
      selectedTitleIds: selectedTitles,
      format: selectedFormat,
      status: selectedStatus,
      avoidTags,
      contentIntensity,
      completedAt: new Date().toISOString(),
    });
    try {
      if (selectedCodes.length > 0) {
        window.localStorage.setItem(TASTE_CODES_STORAGE_KEY, JSON.stringify(selectedCodes));
      } else {
        window.localStorage.removeItem(TASTE_CODES_STORAGE_KEY);
      }
    } catch {
      // 저장소 제한 환경 무시
    }
    const query = new URLSearchParams();
    if (selectedGenres.length > 0) query.set("taste", selectedGenres.join(","));
    if (selectedCodes.length > 0) {
      const codeKeywords = selectedCodes
        .map((id): string | undefined => TASTE_CODE_OPTIONS.find((opt) => opt.id === id)?.keywords[0])
        .filter((kw): kw is string => Boolean(kw));
      if (codeKeywords.length > 0) query.set("tags", codeKeywords.join(","));
    }
    if (selectedFormat !== "all") query.set("types", selectedFormat);
    if (selectedStatus !== "all") query.set("status", selectedStatus);
    navigate(`/recommend${query.size > 0 ? `?${query.toString()}` : ""}`, { replace: true });
  };

  const intensityLabel = INTENSITY.find((option) => option.value === contentIntensity)?.label ?? "";
  const hasAnyStep1Selection =
    selectedGenres.length > 0 || selectedCodes.length > 0 || selectedTitles.length > 0;

  return (
    <Container size="wide" className="py-8 sm:py-12">
      <figure className="relative mx-auto mb-8 max-w-3xl overflow-hidden rounded-3xl border border-line bg-panel">
        <img
          src="/images/onboarding-taste-spectrum.webp"
          alt=""
          loading="lazy"
          decoding="async"
          width={1920}
          height={822}
          onError={(event) => { event.currentTarget.style.display = "none"; }}
          className="aspect-[21/9] w-full object-cover"
        />
        <figcaption className="absolute bottom-3 left-3 rounded-full border border-line bg-canvas/90 px-3 py-1.5 text-xs font-bold text-fg [word-break:keep-all]">
          장르를 고를 때마다 아래 스펙트럼이 색으로 채워져요
        </figcaption>
      </figure>
      <PageIntro variant="unfold">
      <SceneHead scene="cards" title="취향" titleId="taste-title" />

      {error ? (
        <ErrorState
          className="mx-auto mt-5 max-w-2xl"
          title={engagementStatusText("engagement.status.taste.popularLoadFailedTitle", "인기 작품 목록을 불러오지 못했어요")}
          message="장르와 형식만 선택해도 취향 설정을 완료할 수 있어요."
          onRetry={() => setLoadTick((tick) => tick + 1)}
        />
      ) : null}

      <section className="mx-auto mt-8 max-w-3xl rounded-3xl border border-line bg-card p-5 sm:p-6" aria-label="취향 스펙트럼 단계">
        {/* 단계 표시 + 실시간 스펙트럼 바 — 어느 단계에서도 선택이 바로 색으로 채워진다 */}
        <div className="flex items-center justify-between gap-3 text-xs">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="진행 단계">
            {STEPS.map((item, index) => (
              <li key={item.id} className="flex items-center gap-2">
                {index > 0 ? <span aria-hidden="true" className="text-fg-3">→</span> : null}
                <span className={cn("font-bold", step === item.id ? "text-accent" : "text-fg-3")}>
                  {item.id}. {item.label}
                </span>
              </li>
            ))}
          </ol>
          <span className="shrink-0 font-semibold text-fg-3">{step}/4단계</span>
        </div>
        <div className="mt-4 space-y-3">
          <TasteSpectrumBar genres={selectedGenres} />
          <SurfaceTelemetryAudioHud
            testId="taste-onboarding-telemetry-hud"
            title="취향 스펙트럼 구성 현황"
            summaryBadge={`${step}/4단계 · ${intensityLabel}`}
            segments={[
              { id: "genres", label: "선호 장르", value: selectedGenres.length, unit: "개", tone: "good" },
              { id: "codes", label: "전개 코드", value: selectedCodes.length, unit: "개", tone: "accent" },
              { id: "titles", label: "선택 작품", value: selectedTitles.length, unit: "편", tone: "cool" },
              { id: "avoid", label: "회피 태그", value: avoidTags.length, unit: "개", tone: avoidTags.length > 0 ? "warn" : "muted" },
            ]}
          />
        </div>

        {step === 1 ? (
          <div className="mt-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-panel/70 p-3">
              <div role="group" aria-label="빠른 취향 프리셋" className="flex flex-wrap items-center gap-2">
                {TASTE_QUICK_PRESETS.map((preset) => {
                  const active =
                    preset.genres.every((genre) => selectedGenres.includes(genre)) &&
                    preset.codes.every((code) => selectedCodes.includes(code));
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={preset.testId}
                      aria-pressed={active}
                      onClick={() => applyPreset(preset.genres, preset.codes)}
                      style={{ minHeight: "44px" }}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-bold transition-colors break-keep",
                        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                data-testid="taste-reset-selections"
                disabled={!hasAnyStep1Selection}
                onClick={resetSelections}
                style={{ minHeight: "44px" }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 break-keep"
              >
                <RotateCcw size={13} aria-hidden="true" />
                선택 초기화
              </button>
            </div>

            <h2 className="font-bold text-fg [word-break:keep-all]">좋아하는 장르를 2개 이상 골라 주세요</h2>
            <p className="mt-1 text-xs leading-5 text-fg-3 [word-break:keep-all]">고르는 대로 위 스펙트럼 바가 장르 색으로 채워져요.</p>
            <div role="group" aria-label="선호 장르" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ONBOARDING_GENRES.map((genre) => {
                const selected = selectedGenres.includes(genre);
                const color = genreColor(genre);
                return (
                  <button
                    key={genre}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      touch();
                      setSelectedGenres((current) =>
                        selected ? current.filter((value) => value !== genre) : [...current, genre],
                      );
                    }}
                    style={{
                      minHeight: "44px",
                      borderColor: selected ? color : undefined,
                      backgroundColor: selected ? genreTint(genre, 0.14) : undefined,
                    }}
                    className={cn(
                      "flex h-12 min-h-11 items-center justify-center rounded-xl border text-sm transition-colors",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      selected
                        ? "border-line bg-panel font-bold text-fg"
                        : "border-line bg-panel font-semibold text-fg-2 hover:border-line-strong",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                      {genre}
                    </span>
                  </button>
                );
              })}
            </div>

            <h3 className="mt-6 text-sm font-bold text-fg [word-break:keep-all]">
              선호 전개·코드가 있다면 골라 주세요 <span className="font-semibold text-fg-3">(1단계 · 선택)</span>
            </h3>
            <div role="group" aria-label="선호 전개 코드" className="mt-2.5 flex flex-wrap gap-2">
              {TASTE_CODE_OPTIONS.map((code) => {
                const selected = selectedCodes.includes(code.id);
                return (
                  <button
                    key={code.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      touch();
                      setSelectedCodes((current) =>
                        selected ? current.filter((id) => id !== code.id) : [...current, code.id],
                      );
                    }}
                    className={cn(
                      "min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors duration-150 active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none",
                      selected
                        ? "border-cool/50 bg-cool/15 text-cool"
                        : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    #{code.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg">
                재미있게 본 작품이 있으면 골라 주세요 <span className="font-semibold text-fg-3">(선택)</span>
              </h3>
              {popular.length > 0 ? (
                <div className="relative w-full sm:w-56">
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                  <input
                    type="search"
                    data-testid="taste-popular-search"
                    aria-label="인기 작품 검색"
                    value={popularQuery}
                    onChange={(event) => setPopularQuery(event.target.value)}
                    placeholder="작품명·작가·장르 검색"
                    className="min-h-11 w-full rounded-xl border border-line bg-panel pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
                  />
                </div>
              ) : null}
            </div>
            {popular.length > 0 ? (
              filteredPopular.length > 0 ? (
                <div className="mt-3 grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                  {filteredPopular.map((title) => {
                    const selected = selectedTitles.includes(title.id);
                    return (
                      <button
                        key={title.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          touch();
                          setSelectedTitles((current) =>
                            selected ? current.filter((id) => id !== title.id) : [...current, title.id],
                          );
                        }}
                        style={{ minHeight: "44px" }}
                        className={cn(
                          "relative flex min-h-11 flex-col items-center rounded-xl border bg-panel p-2 transition-colors",
                          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                          selected ? "border-accent bg-accent-soft/30" : "border-line hover:border-line-strong",
                        )}
                      >
                        <MiniPoster title={title} className="aspect-[3/4] w-14 rounded shadow-sm" />
                        <span className="mt-1.5 block w-full px-1 text-center text-xs font-semibold leading-4 text-fg line-clamp-1">
                          {title.title}
                        </span>
                        {selected ? (
                          <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent shadow" aria-hidden="true">
                            ✓
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-xs text-fg-3">
                  <span>검색어와 일치하는 인기 작품이 없어요.</span>
                  <button
                    type="button"
                    onClick={() => setPopularQuery("")}
                    style={{ minHeight: "44px" }}
                    className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 font-semibold text-fg-2 hover:border-line-strong hover:text-fg"
                  >
                    검색어 지우기
                  </button>
                </div>
              )
            ) : loading ? (
              <div role="status" aria-label={engagementStatusText("engagement.status.taste.listLoadingAria", "작품 목록을 불러오는 중")} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Array.from({ length: 8 }, (_, index) => (
                  <span key={index} className="flex flex-col items-center rounded-xl border border-line bg-panel p-2" aria-hidden="true">
                    <span className="aspect-[3/4] w-14 rounded bg-line/60" />
                    <span className="mt-2 h-3 w-16 rounded bg-line/50" />
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-fg-3">
                {error ? engagementStatusText("engagement.status.taste.listLoadFailedSkip", "작품 목록을 불러오지 못해 건너뛰어요. 장르만 골라도 완료할 수 있어요.") : engagementStatusText("engagement.status.taste.popularEmpty", "지금은 보여 줄 인기 작품이 없어요. 장르만 골라도 취향을 완성할 수 있어요.")}
              </p>
            )}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="mt-6">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-good/10 text-good">
                <ShieldCheck size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-bold text-fg">감상 강도</h2>
                <p className="mt-1 text-xs leading-5 text-fg-3">언제든 다시 바꿀 수 있고, 고른 내용은 이 브라우저의 추천 화면에 쓰여요.</p>
              </div>
            </div>
            <div role="group" aria-label="감상 강도" className="mt-5 grid gap-2 sm:grid-cols-3">
              {INTENSITY.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={contentIntensity === option.value}
                  onClick={() => { touch(); setContentIntensity(option.value); }}
                  style={{ minHeight: "80px" }}
                  className={cn(
                    "min-h-20 rounded-2xl border p-3 text-left transition-colors",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    contentIntensity === option.value
                      ? "border-accent bg-accent-soft/40"
                      : "border-line bg-panel hover:border-line-strong",
                  )}
                >
                  <strong className="text-sm text-fg">{option.label}</strong>
                  <span className="mt-1 block text-xs leading-5 text-fg-3">{option.description}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="mt-6">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-good/10 text-good">
                <ShieldCheck size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-bold text-fg">회피 태그</h2>
                <p className="mt-1 text-xs leading-5 text-fg-3">고른 태그가 명시된 작품은 추천에서 제외해요. 공식 콘텐츠 경고를 대신하지 않아요.</p>
              </div>
            </div>
            <div role="group" aria-label="회피 태그" className="mt-5 flex flex-wrap gap-2">
              {AVOID_TAGS.map((tag) => {
                const selected = avoidTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => { touch(); setAvoidTags((current) => selected
                      ? current.filter((value) => value !== tag)
                      : [...current, tag]); }}
                    style={{ minHeight: "44px" }}
                    className={cn(
                      "min-h-11 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      selected
                        ? "border-warn/45 bg-warn/10 text-warn"
                        : "border-line bg-panel text-fg-2 hover:border-line-strong",
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-fg [word-break:keep-all]">취향 스펙트럼이 완성됐어요</h2>
              <button
                type="button"
                data-testid="taste-export-csv"
                onClick={exportTasteCsv}
                style={{ minHeight: "44px" }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent break-keep"
              >
                <Download size={14} aria-hidden="true" />
                취향 스펙트럼 CSV 저장
              </button>
            </div>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <div className="rounded-2xl bg-panel p-3">
                <dt className="text-xs font-bold text-fg-3">고른 장르</dt>
                <dd className="mt-1 font-bold text-fg [word-break:keep-all]">{selectedGenres.length > 0 ? selectedGenres.join(" · ") : "없음"}</dd>
              </div>
              <div className="rounded-2xl bg-panel p-3">
                <dt className="text-xs font-bold text-fg-3">감상 강도</dt>
                <dd className="mt-1 font-bold text-fg">{intensityLabel}</dd>
              </div>
              <div className="rounded-2xl bg-panel p-3">
                <dt className="text-xs font-bold text-fg-3">회피 태그</dt>
                <dd className="mt-1 font-bold text-fg">{avoidTags.length > 0 ? `${avoidTags.length}개` : "없음"}</dd>
              </div>
            </dl>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <span className="block text-xs font-semibold text-fg-3">선호 포맷</span>
                <div role="group" aria-label="선호 포맷" className="mt-2 flex gap-2">
                  {FORMAT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selectedFormat === option.value}
                      onClick={() => { touch(); setSelectedFormat(option.value); }}
                      style={{ minHeight: "44px" }}
                      className={cn(
                        "min-h-11 flex-1 rounded-xl border p-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        selectedFormat === option.value
                          ? "border-accent bg-accent-soft/30 text-accent"
                          : "border-line bg-panel text-fg-2 hover:border-line-strong",
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-xs font-semibold text-fg-3">선호 상태</span>
                <div role="group" aria-label="선호 상태" className="mt-2 flex gap-2">
                  {STATUS_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selectedStatus === option.value}
                      onClick={() => { touch(); setSelectedStatus(option.value); }}
                      style={{ minHeight: "44px" }}
                      className={cn(
                        "min-h-11 flex-1 rounded-xl border p-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        selectedStatus === option.value
                          ? "border-accent bg-accent-soft/30 text-accent"
                          : "border-line bg-panel text-fg-2 hover:border-line-strong",
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <h3 className="mt-6 text-sm font-bold text-fg [word-break:keep-all]">
              {recommendedTitles.matched > 0 ? "고른 장르로 골라 본 추천 작품" : "지금 인기 있는 작품"}
            </h3>
            {recommendedTitles.titles.length > 0 ? (
              <ul className="mt-3 grid gap-3 sm:grid-cols-3">
                {recommendedTitles.titles.map((title) => (
                  <li key={title.id} className="min-w-0">
                    <Link
                      href={`/title/${encodeURIComponent(title.slug)}`}
                      className="flex min-h-11 items-center gap-3 rounded-2xl bg-panel p-3 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <MiniPoster title={title} className="aspect-[3/4] w-12 shrink-0 rounded shadow-sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-fg">{title.title}</p>
                        <p className="mt-0.5 truncate text-xs text-fg-3">{title.author}</p>
                        <p className="mt-0.5 truncate text-xs text-fg-3">{title.genres.join(" · ")}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs leading-5 text-fg-3">
                {error
                  ? engagementStatusText("engagement.status.taste.previewLoadFailedSkip", "작품 목록을 불러오지 못해 추천 미리보기를 건너뛰어요. 저장한 취향은 추천 화면에 그대로 반영돼요.")
                  : loading
                    ? engagementStatusText("engagement.status.taste.previewLoadingSkip", "작품 목록을 불러오는 중이라 추천 미리보기를 건너뛰어요. 저장한 취향은 추천 화면에 그대로 반영돼요.")
                    : engagementStatusText("engagement.status.taste.previewEmptySkip", "지금은 보여 줄 작품이 없어 추천 미리보기를 건너뛰어요. 저장한 취향은 추천 화면에 그대로 반영돼요.")}
              </p>
            )}
          </div>
        ) : null}

        {/* 단계 이동 */}
        <div className="mt-7 flex items-center justify-between gap-3 border-t border-line/60 pt-5">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((current) => Math.max(1, current - 1))}
              style={{ minHeight: "44px" }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-4 text-sm font-bold text-fg-2 transition-colors hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              이전
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate("/recommend")}
              style={{ minHeight: "44px" }}
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-4 text-sm font-bold text-fg-2 transition-colors hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              닫기
            </button>
          )}
          {step < 4 ? (
            <button
              type="button"
              disabled={step === 1 && selectedGenres.length < 2}
              onClick={() => setStep((current) => Math.min(4, current + 1))}
              style={{ minHeight: "44px" }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              {step === 1 && selectedGenres.length < 2 ? "장르를 2개 이상 골라 주세요" : "다음"}
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={complete}
              style={{ minHeight: "44px" }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Wand2 size={14} aria-hidden="true" />
              추천 화면으로 이동
            </button>
          )}
        </div>
      </section>
      </PageIntro>
    </Container>
  );
}
