import {
  Check,
  ChevronDown,
  Coffee,
  Link2,
  Lock,
  LogIn,
  Plus,
  Search,
  ShieldCheck,
  Compass,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import "./community-workroom.css";
import { copyText } from "@/shared/lib/copy-text";

import {
  COMMUNITY_CAFE_KINDS,
} from "@/shared/lib/types";
import type {
  CommunityCafe,
  CommunityCafeJoinPolicy,
  CommunityCafeKind,
  CommunityCafePostingPolicy,
  CommunityCafeRule,
  CommunityCafeVisibility,
} from "@/shared/lib/types";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { useApp, useHydrated } from "@/shared/lib/store";
import { GENRES } from "@/shared/lib/taxonomy";
import { cn, relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { api, getApiErrorMessage } from "@/platform/api";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";
import {
  defineBilingualText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  MotionIllustration,
} from "@/shared/motion-assets";
import {
  CAFE_JOIN_POLICY_LABEL_KEYS,
  CAFE_KIND_ILLUSTRATIONS,
  CAFE_KIND_LABEL_KEYS,
  CAFE_POSTING_POLICY_LABEL_KEYS,
  CAFE_VISIBILITY_LABEL_KEYS,
} from "./community-cafe-labels";
import { CafesEcosystemVisualBar } from "./CafesEcosystemVisualBar";
import { WorkspaceCafeHubPanel } from "./WorkspaceCafeHubPanel";

const COPY = {
  docTitle: defineBilingualText("cafesPage", "docTitle", "회원 카페 · 커뮤니티", "Member cafés · Community"),
  eyebrow: defineBilingualText("cafesPage", "eyebrow", "회원 소모임", "Member clubs"),
  pageTitle: defineBilingualText("cafesPage", "pageTitle", "회원 카페", "Member cafés"),
  listTitle: defineBilingualText("cafesPage", "listTitle", "카페 목록", "Café list"),
  resetFilters: defineBilingualText("cafesPage", "resetFilters", "필터 초기화", "Reset filters"),
  retryLoad: defineBilingualText("cafesPage", "retryLoad", "다시 시도", "Retry"),
  copyLink: defineBilingualText("cafesPage", "copyLink", "필터 링크 복사", "Copy filter link"),
  linkCopied: defineBilingualText("cafesPage", "linkCopied", "링크 복사됨", "Link copied"),
  copyFailure: defineBilingualText("cafesPage", "copyFailure", "복사하지 못했어요. 아래 필터 주소를 직접 복사하세요.", "Could not copy. Copy the filter link below."),
  clearQuery: defineBilingualText("cafesPage", "clearQuery", "검색어 지우기", "Clear search"),
  resultCount: defineBilingualText("cafesPage", "resultCount", "불러온 카페 {count}개", "{count} cafés loaded"),
  heroLede: defineBilingualText(
    "cafesPage",
    "heroLede",
    "작품·창작자·장르·프로젝트 중심 회원 소모임이에요.",
    "Member-made clubs around works, creators, genres, and projects.",
  ),
  heroImageAlt: defineBilingualText(
    "cafesPage",
    "heroImageAlt",
    "작품과 장르 이야기로 모이는 회원 카페 일러스트",
    "Illustration of member cafés gathered around works and genres",
  ),
  heroHeadline: defineBilingualText(
    "cafesPage",
    "heroHeadline",
    "작품·장르로 모이는 카페",
    "Cafés built around works and genres",
  ),
  heroSubtitle: defineBilingualText(
    "cafesPage",
    "heroSubtitle",
    "작품·장르·프로젝트 모임을 둘러보고 바로 열어요.",
    "Browse clubs for works, genres, and projects, or start one right away.",
  ),
  heroGuideLabel: defineBilingualText(
    "cafesPage",
    "heroGuideLabel",
    "카페 유형·정책 안내",
    "Café types & policy guide",
  ),
  policyLegend: defineBilingualText(
    "cafesPage",
    "policyLegend",
    "6가지 유형으로 카페를 열고, 공개 범위·가입 방식·작성 권한을 개설 때 바로 정할 수 있어요.",
    "Open a club across 6 types and pick its visibility, join mode, and posting policy right from the start.",
  ),
  chipLoadedLabel: defineBilingualText("cafesPage", "chipLoadedLabel", "카페", "Cafés"),
  chipKindsLabel: defineBilingualText("cafesPage", "chipKindsLabel", "유형", "Types"),
  chipModeLabel: defineBilingualText("cafesPage", "chipModeLabel", "운영", "Mode"),
  chipModeValue: defineBilingualText("cafesPage", "chipModeValue", "회원 주도", "Member-led"),
  newCafeGuideLabel: defineBilingualText(
    "cafesPage",
    "newCafeGuideLabel",
    "개설·정책·규칙 작성 안내",
    "Creation, policy & rules guide",
  ),
  hubToggle: defineBilingualText(
    "cafesPage",
    "hubToggle",
    "작업실·프로젝트별 카페 허브 펼치기",
    "Open workspace & project café hub",
  ),
  linkUnified: defineBilingualText("cafesPage", "linkUnified", "통합 커뮤니티", "Unified community"),
  searchAria: defineBilingualText("cafesPage", "searchAria", "커뮤니티 검색", "Search communities"),
  searchPlaceholder: defineBilingualText("cafesPage", "searchPlaceholder", "이름·소개 검색", "Search names & intros"),
  mineOnly: defineBilingualText("cafesPage", "mineOnly", "내 커뮤니티", "My communities"),
  kindFilterLabel: defineBilingualText("cafesPage", "kindFilterLabel", "커뮤니티 유형", "Community type"),
  kindAll: defineBilingualText("cafesPage", "kindAll", "모든 유형", "All types"),
  genreFilterLabel: defineBilingualText("cafesPage", "genreFilterLabel", "관심 장르", "Genres"),
  genreAll: defineBilingualText("cafesPage", "genreAll", "장르 전체", "All genres"),
  genreAny: defineBilingualText("cafesPage", "genreAny", "자유", "Any"),
  listErrorTitle: defineBilingualText("cafesPage", "listErrorTitle", "커뮤니티 목록을 불러오지 못했어요.", "Couldn't load the community list."),
  listErrorMessage: defineBilingualText(
    "cafesPage",
    "listErrorMessage",
    "{detail} 현재 목록이 비어 있다는 뜻은 아니에요.",
    "{detail} This doesn't mean the list is empty.",
  ),
  emptyTitle: defineBilingualText("cafesPage", "emptyTitle", "조건에 맞는 커뮤니티가 없어요.", "No communities match your filters."),
  emptyDescription: defineBilingualText(
    "cafesPage",
    "emptyDescription",
    "필터를 바꾸거나 새 커뮤니티를 만들어보세요.",
    "Try different filters or create a new community.",
  ),
  managingAria: defineBilingualText("cafesPage", "managingAria", "관리 중", "Managing"),
  membersLabel: defineBilingualText("cafesPage", "membersLabel", "멤버", "Members"),
  postsLabel: defineBilingualText("cafesPage", "postsLabel", "글", "Posts"),
  openedAt: defineBilingualText("cafesPage", "openedAt", "{date} 개설", "Opened {date}"),
  newCafeTitle: defineBilingualText("cafesPage", "newCafeTitle", "새 커뮤니티", "New community"),
  newCafeDescription: defineBilingualText(
    "cafesPage",
    "newCafeDescription",
    "공개 범위와 가입·작성 정책을 개설할 때부터 설정할 수 있어요.",
    "Set visibility, join, and posting policies from the start.",
  ),
  signInToCreate: defineBilingualText("cafesPage", "signInToCreate", "로그인하면 커뮤니티를 만들 수 있어요.", "Sign in to create a community."),
  signInAction: defineBilingualText("cafesPage", "signInAction", "로그인하고 만들기", "Sign in to create"),
  createCafe: defineBilingualText("cafesPage", "createCafe", "커뮤니티 만들기", "Create community"),
  formName: defineBilingualText("cafesPage", "formName", "이름", "Name"),
  formKind: defineBilingualText("cafesPage", "formKind", "유형", "Type"),
  formGenre: defineBilingualText("cafesPage", "formGenre", "장르", "Genre"),
  formDescription: defineBilingualText("cafesPage", "formDescription", "소개", "Description"),
  formVisibility: defineBilingualText("cafesPage", "formVisibility", "공개", "Visibility"),
  formJoin: defineBilingualText("cafesPage", "formJoin", "가입", "Join"),
  formPosting: defineBilingualText("cafesPage", "formPosting", "작성 권한", "Posting policy"),
  formTags: defineBilingualText("cafesPage", "formTags", "태그", "Tags"),
  formRules: defineBilingualText("cafesPage", "formRules", "규칙", "Rules"),
  rulesHint: defineBilingualText("cafesPage", "rulesHint", "(한 줄에 제목|설명)", "(one line: title|description)"),
  rulesPlaceholder: defineBilingualText(
    "cafesPage",
    "rulesPlaceholder",
    "서로 존중하기|비방과 혐오 표현을 금지해요.",
    "Respect each other|No harassment or hate speech.",
  ),
  tagsPlaceholder: defineBilingualText("cafesPage", "tagsPlaceholder", "로판, 리뷰, 창작", "romance fantasy, reviews, creation"),
  close: defineBilingualText("cafesPage", "close", "닫기", "Close"),
  creating: defineBilingualText("cafesPage", "creating", "만드는 중...", "Creating…"),
  create: defineBilingualText("cafesPage", "create", "만들기", "Create"),
  invalidCreateResponse: defineBilingualText(
    "cafesPage",
    "invalidCreateResponse",
    "커뮤니티 생성 응답이 유효하지 않아요.",
    "Invalid community creation response.",
  ),
  createError: defineBilingualText("cafesPage", "createError", "커뮤니티를 만들지 못했어요.", "Couldn't create the community."),
} as const;

const SORTS = [
  { value: "popular", key: defineBilingualText("cafesPage", "sortPopular", "인기순", "Most popular") },
  { value: "recent", key: defineBilingualText("cafesPage", "sortRecent", "최신순", "Newest") },
] as const;

type CafeSortValue = (typeof SORTS)[number]["value"];

function parseCafeSort(raw: string | null): CafeSortValue {
  return raw === "recent" ? "recent" : "popular";
}

function parseCafeKind(raw: string | null): CommunityCafeKind | "" {
  return raw && (COMMUNITY_CAFE_KINDS as readonly string[]).includes(raw) ? (raw as CommunityCafeKind) : "";
}

function parseRules(value: string): CommunityCafeRule[] {
  return value
    .split("\n")
    .map((line, index) => {
      const [rawTitle, ...descriptionParts] = line.split("|");
      const title = rawTitle?.trim() ?? "";
      if (!title) return null;
      return {
        id: `rule-${index + 1}`,
        title,
        description: descriptionParts.join("|").trim(),
      };
    })
    .filter((item): item is CommunityCafeRule => item !== null)
    .slice(0, 12);
}

function policySummary(t: (key: string) => string, cafe: CommunityCafe): string {
  return [
    t(CAFE_VISIBILITY_LABEL_KEYS[cafe.visibility]),
    t(CAFE_JOIN_POLICY_LABEL_KEYS[cafe.joinPolicy]),
    t(CAFE_POSTING_POLICY_LABEL_KEYS[cafe.postingPolicy]),
  ].join(" · ");
}

export function CafesPage() {
  useBilingualI18nRevision();
  const t = useT();
  const language = useI18n((state) => state.lang);
  const isEnglish = (normalizeLocaleCode(language) ?? "").startsWith("en");
  const pageLang = isEnglish ? "en" : "ko";

  useDocumentTitle(t(COPY.docTitle));
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const userId = useApp((state) => state.userId);
  const sessionToken = useApp((state) => state.sessionToken);
  const hydrated = useHydrated();
  const authHeaders = useMemo(
    () => (sessionToken ? { "x-user-id": sessionToken } : undefined),
    [sessionToken],
  );

  const [cafes, setCafes] = useState<CommunityCafe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const genre = searchParams.get("genre") ?? "";
  const kind = parseCafeKind(searchParams.get("kind"));
  const sort = parseCafeSort(searchParams.get("sort"));
  const [mineOnly, setMineOnly] = useState(false);
  const queryText = (searchParams.get("q") ?? "").trim();
  const [searchText, setSearchText] = useState(queryText);
  const [copyResult, setCopyResult] = useState<{ url: string; ok: boolean } | null>(null);
  const publicFilters = new URLSearchParams();
  if (sort !== "popular") publicFilters.set("sort", sort);
  if (kind) publicFilters.set("kind", kind);
  if (genre) publicFilters.set("genre", genre);
  if (searchText.trim()) publicFilters.set("q", searchText.trim());
  const suffix = publicFilters.toString();
  const shareUrl = `${typeof window === "undefined" ? "" : window.location.origin}/community/cafes${suffix ? `?${suffix}` : ""}`;
  const copiedLink = copyResult?.url === shareUrl && copyResult.ok;
  const [refreshTick, setRefreshTick] = useState(0);

  const [composeOpen, setComposeOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [composeGenre, setComposeGenre] = useState("");
  const [composeKind, setComposeKind] = useState<CommunityCafeKind>("genre");
  const [visibility, setVisibility] = useState<CommunityCafeVisibility>("public");
  const [joinPolicy, setJoinPolicy] = useState<CommunityCafeJoinPolicy>("open");
  const [postingPolicy, setPostingPolicy] = useState<CommunityCafePostingPolicy>("members");
  const [tagsText, setTagsText] = useState("");
  const [rulesText, setRulesText] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [hubOpen, setHubOpen] = useState(false);

  const syncUrlParams = useCallback(
    (patch: {
      readonly sort?: CafeSortValue;
      readonly kind?: CommunityCafeKind | "";
      readonly genre?: string;
      readonly q?: string;
    }) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(patch)) {
        if (!value || (key === "sort" && value === "popular")) next.delete(key);
        else next.set(key, value);
      }
      if (next.toString() === searchParams.toString()) return;
      setCopyResult(null);
      navigate(
        { pathname: location.pathname, search: next.toString(), hash: location.hash },
        { replace: true, preventScrollReset: true, state: location.state },
      );
    },
    [location.hash, location.pathname, location.state, navigate, searchParams, setCopyResult],
  );

  useEffect(() => { setSearchText(queryText); }, [queryText]);
  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === queryText) return;
    const timer = setTimeout(() => syncUrlParams({ q: trimmed }), 250);
    return () => clearTimeout(timer);
  }, [queryText, searchText, syncUrlParams]);

  useEffect(() => {
    if (mineOnly && !userId) setMineOnly(false);
  }, [mineOnly, userId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api
      .get<{ items?: unknown }>("/community/cafes", {
        params: {
          sort,
          genre: genre || undefined,
          kind: kind || undefined,
          q: queryText || undefined,
          mine: mineOnly || undefined,
        },
        headers: authHeaders,
        signal: controller.signal,
      })
      .then((data) => {
        if (!controller.signal.aborted) setCafes(Array.isArray(data?.items) ? (data.items as CommunityCafe[]) : []);
      })
      .catch(async (caught) => {
        if (controller.signal.aborted || (caught as Error).name === "AbortError") return;
        const message = await getApiErrorMessage(caught, t(COPY.listErrorTitle));
        if (!controller.signal.aborted) setError(message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [authHeaders, genre, kind, mineOnly, queryText, refreshTick, sort, t]);

  const handleCopyFilterLink = async () => {
    const ok = await copyText(shareUrl);
    setCopyResult({ url: shareUrl, ok });
  };

  const resetAllFilters = () => {
    setSearchText("");
    setMineOnly(false);
    syncUrlParams({ sort: "popular", genre: "", kind: "", q: "" });
  };

  async function createCafe() {
    if (!userId || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const created = await api.post<CommunityCafe>(
        "/community/cafes",
        {
          name,
          description,
          genre: composeGenre,
          kind: composeKind,
          visibility,
          joinPolicy,
          postingPolicy,
          tags: tagsText.split(",").map((tag) => tag.trim()).filter(Boolean),
          rules: parseRules(rulesText),
        },
        { headers: authHeaders },
      );
      if (!created?.slug) throw new Error(t(COPY.invalidCreateResponse));
      navigate(`/community/cafes/${encodeURIComponent(created.slug)}`);
    } catch (caught) {
      setCreateError(await getApiErrorMessage(caught, t(COPY.createError)));
    } finally {
      setCreating(false);
    }
  }

  const hasActiveFacet = Boolean(kind || genre || queryText || sort !== "popular" || mineOnly);

  return (
    <div lang={pageLang} className="cafe-directory">
      <Container size="wide" className="relative py-6 sm:py-8 lg:py-10">
        <SceneHead
          scene="cafe"
          size="strip"
          title={t(COPY.pageTitle)}
          className="mb-4 sm:mb-5"
          corner={<SiteContextualSubNav pathnameOverride="/cafes" />}
          action={{ label: t(COPY.newCafeTitle), icon: Plus, href: "#cafe-new" }}
          more={[
            {
              id: "copy-link",
              label: copiedLink ? t(COPY.linkCopied) : t(COPY.copyLink),
              icon: copiedLink ? Check : Link2,
              onSelect: () => void handleCopyFilterLink(),
            },
            {
              id: "unified",
              label: t(COPY.linkUnified),
              icon: UsersRound,
              to: "/community",
            },
          ]}
          moreLabel={isEnglish ? "More" : "더보기"}
        />
        <div className="mb-5">
          <AtelierPageVisualHero
            testId="hero-cafes"
            imageSrc="/brand/atelier-page-heroes/hero-cafes.webp"
            imageAlt={t(COPY.heroImageAlt)}
            eyebrow={t(COPY.eyebrow)}
            title={t(COPY.heroHeadline)}
            subtitle={t(COPY.heroSubtitle)}
            chips={[
              { label: t(COPY.chipLoadedLabel), value: loading || error ? "—" : String(cafes.length) },
              { label: t(COPY.chipKindsLabel), value: String(COMMUNITY_CAFE_KINDS.length) },
              { label: t(COPY.chipModeLabel), value: t(COPY.chipModeValue) },
            ]}
            disclosureLabel={t(COPY.heroGuideLabel)}
            disclosureCount={2}
          >
            <p className="m-0">{t(COPY.heroLede)}</p>
            <p className="m-0">{t(COPY.policyLegend)}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {COMMUNITY_CAFE_KINDS.map((value) => (
                <span
                  key={value}
                  className="inline-flex items-center rounded-md border border-line bg-card px-2 py-0.5 text-xs text-fg-2"
                >
                  {t(CAFE_KIND_LABEL_KEYS[value])}
                </span>
              ))}
            </div>
          </AtelierPageVisualHero>
        </div>
        {copyResult?.url === shareUrl && !copyResult.ok && (
          <label className="event-manual-copy">
            <span role="status">{t(COPY.copyFailure)}</span>
            <input readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
          </label>
        )}
        <div className="cafe-filters mb-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-full sm:basis-56">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
              <span className="sr-only">{t(COPY.searchAria)}</span>
              <input
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                maxLength={80}
                placeholder={t(COPY.searchPlaceholder)}
                className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas pl-9 pr-3 text-sm text-fg outline-none placeholder:text-fg-3 focus:border-accent"
              />
            </label>
            <div role="group" aria-label={t(COPY.listTitle)} className="cafe-sort">
              {SORTS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  data-testid={`cafes-sort-${option.value}`}
                  onClick={() => syncUrlParams({ sort: option.value })}
                  aria-pressed={sort === option.value}
                  className={cn(
                    "min-h-11 rounded-lg px-3 text-xs transition-colors duration-150 motion-reduce:transition-none",
                    sort === option.value ? "bg-raised font-semibold text-fg" : "font-medium text-fg-3 hover:text-fg",
                  )}
                >
                  {t(option.key)}
                </button>
              ))}
            </div>
            {userId && (
              <button
                type="button"
                onClick={() => setMineOnly((current) => !current)}
                aria-pressed={mineOnly}
                className={cn(
                  "min-h-11 rounded-lg border px-3 text-xs font-medium",
                  mineOnly ? "border-accent/55 bg-accent-soft text-accent" : "border-line text-fg-2",
                )}
              >
                {t(COPY.mineOnly)}
              </button>
            )}
          </div>

          {hasActiveFacet && (
            <div data-testid="cafes-active-filters" className="flex flex-wrap items-center gap-1.5">
              {kind && (
                <button
                  type="button"
                  data-testid="cafes-remove-kind-chip"
                  onClick={() => syncUrlParams({ kind: "" })}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent"
                >
                  <span>{t(CAFE_KIND_LABEL_KEYS[kind])}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              )}
              {genre && (
                <button
                  type="button"
                  data-testid="cafes-remove-genre-chip"
                  onClick={() => syncUrlParams({ genre: "" })}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent"
                >
                  <span>{genre}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              )}
              {queryText && (
                <button type="button" className="inline-flex min-h-11 items-center gap-1 text-sm" onClick={() => { setSearchText(""); syncUrlParams({ q: "" }); }}>
                  <span className="sr-only">{t(COPY.clearQuery)} </span>{queryText}<X size={13} aria-hidden="true" />
                </button>
              )}
              {(loading || error || cafes.length > 0) && (
                <button type="button" onClick={resetAllFilters} className="min-h-11 text-sm underline underline-offset-4">
                  {t(COPY.resetFilters)}
                </button>
              )}
            </div>
          )}

          <div className="cafe-selectors">
            <label>
              {t(COPY.kindFilterLabel)}
              <select value={kind} onChange={(event) => syncUrlParams({ kind: parseCafeKind(event.currentTarget.value) })}>
                <option value="">{t(COPY.kindAll)}</option>
                {COMMUNITY_CAFE_KINDS.map((value) => (
                  <option key={value} value={value}>{t(CAFE_KIND_LABEL_KEYS[value])}</option>
                ))}
              </select>
            </label>
            <label>
              {t(COPY.genreFilterLabel)}
              <select value={genre} onChange={(event) => syncUrlParams({ genre: event.currentTarget.value })}>
                <option value="">{t(COPY.genreAll)}</option>
                {genre && !GENRES.some((value) => value === genre) && <option value={genre}>{genre}</option>}
                {GENRES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            {!loading && !error && <div role="status" className="text-sm leading-snug text-fg-2 tabular-nums">{t(COPY.resultCount, { count: String(cafes.length) })}</div>}
          </div>
        </div>

        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="order-1 min-w-0 lg:order-1" aria-labelledby="cafes-list-title">
            <h2 id="cafes-list-title" className="sr-only">{t(COPY.listTitle)}</h2>

            {loading ? (
              <LoadingState variant="cards" cardCount={4} />
            ) : error ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/50 px-4 py-4 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">{t(COPY.listErrorTitle)}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-2">{t(COPY.listErrorMessage, { detail: error })}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setRefreshTick((tick) => tick + 1)}
                  className="min-h-11 shrink-0 rounded-lg border border-line bg-raised px-3.5 text-xs font-medium text-fg hover:border-accent/50"
                >
                  {t(COPY.retryLoad)}
                </button>
              </div>
            ) : cafes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line bg-panel/35 px-6 py-12 text-center">
                <Compass className="mx-auto mb-3 text-fg-3" size={20} />
                <p className="text-sm font-medium text-fg">{t(COPY.emptyTitle)}</p>
                <p className="mt-1 text-xs text-fg-3">{t(COPY.emptyDescription)}</p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11 rounded-lg" })}
                >
                  {t(COPY.resetFilters)}
                </button>
              </div>
            ) : (
              <>
              <CafesEcosystemVisualBar cafes={cafes} isEnglish={isEnglish} />
              <ul className="cafe-results grid gap-5 sm:grid-cols-2" data-ink-stagger>
                {cafes.map((cafe, index) => (
                  <li key={cafe.id} {...introItemProps(index)}>
                    <Link href={`/community/cafes/${encodeURIComponent(cafe.slug)}`} className="cafe-directory-entry">
                      <div className="cafe-entry-visual">
                        <span className="rounded-md bg-pigment-collab/15 px-2.5 py-0.5 text-xs font-semibold text-pigment-collab">
                          {t(CAFE_KIND_LABEL_KEYS[cafe.kind])}
                        </span>
                        <MotionIllustration
                          name={CAFE_KIND_ILLUSTRATIONS[cafe.kind]}
                          size="lg"
                          animated={false}
                        />
                      </div>
                      <div className="flex flex-1 flex-col gap-2 p-4">
                        <div className="flex items-start gap-2.5">
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised/80 text-pigment-collab">
                            {cafe.visibility === "private" ? <Lock size={15} /> : <Coffee size={15} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3>{cafe.name}</h3>
                            <span className="block text-xs text-fg-3">{cafe.genre || t(COPY.genreAny)}</span>
                          </div>
                          {cafe.viewerCanManage && <ShieldCheck size={15} className="text-accent" aria-label={t(COPY.managingAria)} />}
                        </div>
                        <p className="line-clamp-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{cafe.description}</p>
                        {cafe.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {cafe.tags.slice(0, 4).map((tag) => <span key={tag} className="rounded-md bg-raised/65 px-2 py-0.5 text-xs text-fg-2">#{tag}</span>)}
                          </div>
                        )}
                        <div className="cafe-entry-policy">{policySummary(t, cafe)}</div>
                        <div className="mt-auto pt-1 text-xs tabular-nums text-fg-3">
                          {t(COPY.membersLabel)} <span className="font-medium text-fg-2">{cafe.memberCount}</span> · {t(COPY.postsLabel)} <span className="font-medium text-fg-2">{cafe.postCount}</span> · {t(COPY.openedAt, { date: relativeDate(cafe.createdAt, undefined, pageLang) })}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              </>
            )}
          </section>

          <aside className="order-2 min-w-0 lg:order-2">
            <div id="cafe-new" tabIndex={-1} className="cafe-new-panel scroll-mt-8 [word-break:keep-all]">
              <h2 className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-fg"><Plus size={14} className="text-pigment-collab" />{t(COPY.newCafeTitle)}</h2>
              {!hydrated ? (
                <div className="skeleton h-40 rounded-lg" />
              ) : !userId ? (
                <div className="rounded-xl bg-raised/65 px-3 py-4 text-center">
                  <button
                    type="button"
                    onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "community-cafes-create", mode: "login" })}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
                  >
                    <LogIn size={14} aria-hidden="true" />
                    {t(COPY.signInAction)}
                  </button>
                </div>
              ) : !composeOpen ? (
                <button type="button" onClick={() => setComposeOpen(true)} className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2.5 text-xs font-semibold text-on-accent"><Plus size={14} />{t(COPY.createCafe)}</button>
              ) : (
                <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void createCafe(); }}>
                  <label className="block text-xs text-fg-3">{t(COPY.formName)}<input value={name} onChange={(event) => setName(event.target.value.slice(0, 40))} maxLength={40} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg outline-none focus:border-accent/50" /></label>
                  <label className="block text-xs text-fg-3">{t(COPY.formKind)}<select value={composeKind} onChange={(event) => setComposeKind(event.target.value as CommunityCafeKind)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg">{COMMUNITY_CAFE_KINDS.map((value) => <option key={value} value={value}>{t(CAFE_KIND_LABEL_KEYS[value])}</option>)}</select></label>
                  <label className="block text-xs text-fg-3">{t(COPY.formGenre)}<select value={composeGenre} onChange={(event) => setComposeGenre(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg"><option value="">{t(COPY.genreAny)}</option>{GENRES.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                  <label className="block text-xs text-fg-3">{t(COPY.formDescription)}<textarea value={description} onChange={(event) => setDescription(event.target.value.slice(0, 500))} rows={3} maxLength={500} className="mt-1 min-h-11 w-full resize-none rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg outline-none focus:border-accent/50" /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-fg-3">{t(COPY.formVisibility)}<select value={visibility} onChange={(event) => setVisibility(event.target.value as CommunityCafeVisibility)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2 py-2 text-xs text-fg">{Object.keys(CAFE_VISIBILITY_LABEL_KEYS).map((value) => <option key={value} value={value}>{t(CAFE_VISIBILITY_LABEL_KEYS[value as CommunityCafeVisibility])}</option>)}</select></label>
                    <label className="text-xs text-fg-3">{t(COPY.formJoin)}<select value={joinPolicy} onChange={(event) => setJoinPolicy(event.target.value as CommunityCafeJoinPolicy)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2 py-2 text-xs text-fg">{Object.keys(CAFE_JOIN_POLICY_LABEL_KEYS).map((value) => <option key={value} value={value}>{t(CAFE_JOIN_POLICY_LABEL_KEYS[value as CommunityCafeJoinPolicy])}</option>)}</select></label>
                  </div>
                  <label className="block text-xs text-fg-3">{t(COPY.formPosting)}<select value={postingPolicy} onChange={(event) => setPostingPolicy(event.target.value as CommunityCafePostingPolicy)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg">{Object.keys(CAFE_POSTING_POLICY_LABEL_KEYS).map((value) => <option key={value} value={value}>{t(CAFE_POSTING_POLICY_LABEL_KEYS[value as CommunityCafePostingPolicy])}</option>)}</select></label>
                  <label className="block text-xs text-fg-3">{t(COPY.formTags)}<input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder={t(COPY.tagsPlaceholder)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg" /></label>
                  <label className="block text-xs text-fg-3">{t(COPY.formRules)} <span className="text-fg-3/70">{t(COPY.rulesHint)}</span><textarea value={rulesText} onChange={(event) => setRulesText(event.target.value)} rows={3} placeholder={t(COPY.rulesPlaceholder)} className="mt-1 min-h-11 w-full resize-none rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg" /></label>
                  {createError && <p role="alert" className="text-xs text-bad">{createError}</p>}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setComposeOpen(false)} className="min-h-11 rounded-lg border border-line px-3 py-2 text-xs text-fg-3">{t(COPY.close)}</button>
                    <button type="submit" disabled={creating || name.trim().length < 2 || description.trim().length < 2} className="min-h-11 flex-1 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-on-accent disabled:opacity-45">{creating ? t(COPY.creating) : t(COPY.create)}</button>
                  </div>
                </form>
              )}
              <details className="group mt-3 rounded-xl border border-line bg-panel/60 px-3 py-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  <span>{t(COPY.newCafeGuideLabel)}</span>
                  <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="grid gap-1.5 border-t border-line/70 py-2.5 text-xs leading-relaxed text-fg-3">
                  <p className="m-0">{t(COPY.newCafeDescription)}</p>
                  {!userId ? <p className="m-0">{t(COPY.signInToCreate)}</p> : null}
                  <p className="m-0">{t(COPY.formRules)} {t(COPY.rulesHint)}</p>
                </div>
              </details>
            </div>
          </aside>
        </div>
        <details
          open={hubOpen}
          onToggle={(event) => setHubOpen(event.currentTarget.open)}
          className="group mt-8 rounded-2xl border border-line bg-card/70 px-4 py-1 [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>{t(COPY.hubToggle)}</span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="border-t border-line/70 py-4">
            {hubOpen ? <WorkspaceCafeHubPanel /> : null}
          </div>
        </details>
      </Container>
    </div>
  );
}
