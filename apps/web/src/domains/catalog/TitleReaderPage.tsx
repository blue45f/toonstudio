import { catalogStatusText } from "./catalog-status-i18n";
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link as RouterLink, useLocation, useNavigate, useNavigationType, useParams } from "react-router-dom";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import {
  findReaderDiaryReturn, readReaderDiaryIntent, rememberReaderDiaryIntent,
  READER_DIARY_FOCUS_ID, READER_DIARY_HREF, setReaderDiaryReturnPending,
} from "@/domains/engagement/public/reader-diary-intent";
import { useApp } from "@/shared/lib/store";
import type { Title } from "@/shared/lib/types";

import { resolveTitleEpisodes, resolveTotalEpisodes } from "./title-episodes";
import {
  readTitleEpisodeRowState,
  titleEpisodeDetailHref,
  titleEpisodeGuideHref,
  titleEpisodeReturnSearch,
  titleEpisodeRowState,
} from "./title-episode-navigation";
import { TitleNotFound } from "./TitleNotFound";
import { TitleReaderFocusRhythmBar } from "./TitleReaderFocusRhythmBar";
import { TitleReaderImmersiveCreationBar } from "./TitleReaderImmersiveCreationBar";
import { TitleReaderReaBridgeCard } from "./TitleReaderReaBridgeCard";
import { ReaderPlatformNote, ReaderPlatformNotice } from "./ReaderPlatformNotice";
import { resolveExternalPlatformGuide } from "./title-episode-empty-guide";
import { loadReaderFocusCalm, saveReaderFocusCalm } from "./title-reader-rhythm";
import {
  buildReaderEpisodeShareHref,
  downloadTitleReaderEpisodesCsv,
  parseReaderComfortSearch,
} from "./title-reader-csv";
import { useLocalCatalogFallback } from "./local-catalog-fallback";
import { useTitleTrustSeal } from "./use-title-trust-seal";
import "./title-reader-atelier.css";

import { useExperimentalFeatureSettings } from "@/shared/hooks/use-experimental-feature-settings";
import { useScreenWakeLock } from "@/shared/hooks/use-screen-wake-lock";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { ReaderTrustSealBadge } from "@/shared/components/ReaderTrustSealBadge";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { PLATFORMS } from "@/shared/lib/platforms";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import Link from "@/shared/navigation/router-link";
import { useApiResource } from "@/platform/use-api-resource";
import { useAppConfig } from "@/platform/environment/use-app-config";

const bi = (ko: string, en: string) =>
  translateBilingualValueForActiveLocale("TitleReaderPage", ko, en);

interface ReaderTitleResponse {
  title: Title;
}

type ReaderTheme = "dark" | "oled" | "sepia" | "paper";
type ReaderWidth = "narrow" | "standard" | "wide";
type AutoScrollSpeed = 1 | 1.5 | 2;
interface ReaderComfortPrefs { theme: ReaderTheme; width: ReaderWidth; speed: AutoScrollSpeed }

const COMFORT_STORAGE_KEY = "toonstudio.reader-comfort.v1";
const DEFAULT_COMFORT: ReaderComfortPrefs = { theme: "dark", width: "standard", speed: 1 };

function loadComfortPrefs(search = ""): ReaderComfortPrefs {
  const urlOverride = parseReaderComfortSearch(search);
  try {
    const raw = window.localStorage.getItem(COMFORT_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_COMFORT,
        ...(urlOverride.theme ? { theme: urlOverride.theme } : {}),
        ...(urlOverride.width ? { width: urlOverride.width } : {}),
      };
    }
    const p = JSON.parse(raw) as Partial<ReaderComfortPrefs>;
    const theme: ReaderTheme = urlOverride.theme ?? (p.theme === "oled" || p.theme === "sepia" || p.theme === "paper" ? p.theme : "dark");
    const width: ReaderWidth = urlOverride.width ?? (p.width === "narrow" || p.width === "wide" ? p.width : "standard");
    const speed: AutoScrollSpeed = p.speed === 1.5 || p.speed === 2 ? p.speed : 1;
    return { theme, width, speed };
  } catch {
    return {
      ...DEFAULT_COMFORT,
      ...(urlOverride.theme ? { theme: urlOverride.theme } : {}),
      ...(urlOverride.width ? { width: urlOverride.width } : {}),
    };
  }
}

function saveComfortPrefs(prefs: ReaderComfortPrefs): void {
  try { window.localStorage.setItem(COMFORT_STORAGE_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

const WIDTH_CLASSES: Record<ReaderWidth, string> = {
  narrow: "max-w-[580px]",
  standard: "max-w-[720px]",
  wide: "max-w-[900px]",
};

function ReaderShell({
  title,
  episode,
  total,
  platformLink,
  publishedEpisodes,
  diaryEpisode,
}: {
  title: Title;
  episode: number;
  total: number | undefined;
  platformLink: { name: string; href: string } | null;
  publishedEpisodes: readonly number[];
  diaryEpisode: number | null;
}) {
  useBilingualI18nRevision();
  const navigate = useNavigate();
  const location = useLocation();
  const navigation = useNavigationType();
  const actorId = useAuthActorId();
  const appOwner = useApp((state) => state.userId);
  const ownerId = actorId === appOwner ? actorId : null;
  // 운영자가 발급하고 서명 해시가 맞는 인증만 배지로 보여준다. 없으면 배지 자리를 통째로 뺀다.
  const trustSeal = useTitleTrustSeal(title.slug);
  // 실험 기능: 읽는 동안 화면 꺼짐 방지 — 지원 환경에서, 설정이 켜져 있을 때만 붙잡는다.
  const labSettings = useExperimentalFeatureSettings();
  useScreenWakeLock(labSettings.readerWakeLock);
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const settingsToggleRef = useRef<HTMLButtonElement>(null);
  const episodeToggleRef = useRef<HTMLButtonElement>(null);
  const hiddenChromeFocusRef = useRef<HTMLElement | null>(null);
  const pendingPanelFocusRef = useRef<HTMLElement | null>(null);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [comfort, setComfort] = useState<ReaderComfortPrefs>(() => loadComfortPrefs(location.search));
  const [focusCalm, setFocusCalm] = useState<boolean>(() => loadReaderFocusCalm());
  const [episodeDrawerOpen, setEpisodeDrawerOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const detailPath = `/title/${encodeURIComponent(title.slug)}`;
  const readerHref = `${detailPath}/read/${episode}${location.search}${location.hash}`;
  const originEpisode = readTitleEpisodeRowState(location.state, title.slug);
  const returnSearch = titleEpisodeReturnSearch(new URLSearchParams(location.search).get("fromEpisodes"));
  const originState = useMemo(() => originEpisode === null
    ? undefined : titleEpisodeRowState(title.slug, originEpisode), [originEpisode, title.slug]);
  const returnEpisode = originEpisode !== null && publishedEpisodes.includes(originEpisode) ? originEpisode : null;
  const returnState = returnEpisode === null ? undefined : originState;
  const listDetailPath = titleEpisodeDetailHref(title.slug, returnSearch);
  const listPath = returnState ? listDetailPath : `${listDetailPath}#episodes`;
  const exitPath = originEpisode === null ? listDetailPath : listPath;
  const exitLabel = returnEpisode !== null
    ? formatI18nTemplate(bi("{v0}화 목록으로", "Back to episode {v0} in the list"), { v0: String(returnEpisode) })
    : originEpisode !== null ? bi("회차 목록으로 돌아가기", "Back to the episode list")
      : bi("작품 상세로 나가기", "Back to title details");
  const [returnIntent] = useState(() => {
    const intent = navigation === "POP" ? findReaderDiaryReturn(location.key, ownerId)
      : readReaderDiaryIntent(location.state, ownerId);
    return intent?.readerHref === readerHref && intent.titleId === title.id ? intent : null;
  });
  const restoreDiary = returnIntent?.ownerId === ownerId ? returnIntent : null;
  // 감상 일기에서 돌아오면 눌렀던 기록 링크가 더보기 안에 있으므로 펼친 채로 시작한다.
  const [settingsOpen, setSettingsOpen] = useState(() => Boolean(restoreDiary));

  const openDiary = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!ownerId || getAuthUserId() !== ownerId || useApp.getState().userId !== ownerId
      || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const intent = rememberReaderDiaryIntent({
      ownerId, titleId: title.id, slug: title.slug, confirmedEpisode: diaryEpisode, readerHref,
    }, location.key, restoreDiary ?? undefined);
    if (!intent) return;
    event.preventDefault();
    navigate(READER_DIARY_HREF, { state: { readerDiaryIntent: intent.token } });
  };

  const previousEpisode = publishedEpisodes.filter((number) => number < episode).at(-1);
  const nextEpisode = publishedEpisodes.find((number) => number > episode);
  const hasPrev = previousEpisode != null;
  const hasNext = nextEpisode != null;
  const currentEpisodeConfirmed = publishedEpisodes.includes(episode);

  const updateComfort = useCallback((patch: Partial<ReaderComfortPrefs>) => {
    setComfort((prev) => {
      const next = { ...prev, ...patch };
      saveComfortPrefs(next);
      return next;
    });
  }, []);

  const toggleFocusCalm = useCallback(() => {
    setFocusCalm((prev) => {
      const next = !prev;
      saveReaderFocusCalm(next);
      return next;
    });
  }, []);

  const pokeChrome = useCallback(() => setChromeVisible(true), []);

  const copyEpisodeShareLink = useCallback(() => {
    const href = buildReaderEpisodeShareHref(
      window.location.origin,
      title.slug,
      episode,
      comfort.theme,
      comfort.width,
    );
    void navigator.clipboard?.writeText?.(href);
    setCopiedLink(true);
  }, [comfort.theme, comfort.width, episode, title.slug]);

  const toggleChrome = useCallback(() => {
    if (chromeVisible) {
      const active = document.activeElement;
      const insideChrome = active instanceof HTMLElement
        && (headerRef.current?.contains(active) || footerRef.current?.contains(active));
      hiddenChromeFocusRef.current = insideChrome ? active : null;
      if (insideChrome) rootRef.current?.focus({ preventScroll: true });
    }
    setChromeVisible(!chromeVisible);
  }, [chromeVisible]);

  // inert를 해제한 DOM 반영 뒤에만 숨기기 전 조작부 또는 닫힌 패널의 토글로 복귀한다.
  useEffect(() => {
    if (!chromeVisible) return;
    const pending = pendingPanelFocusRef.current;
    const target = pending ?? hiddenChromeFocusRef.current;
    const shouldRestore = pending != null || document.activeElement === rootRef.current;
    pendingPanelFocusRef.current = null;
    hiddenChromeFocusRef.current = null;
    if (shouldRestore && target?.isConnected) target.focus({ preventScroll: true });
  }, [chromeVisible, settingsOpen, episodeDrawerOpen]);

  // 복귀 시 브라우저가 이미 다른 조작부에 준 초점은 유지한다.
  useEffect(() => {
    if (restoreDiary) setReaderDiaryReturnPending(restoreDiary, false);
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && active.id !== "main-content") return;
    const target = restoreDiary ? rootRef.current?.querySelector<HTMLElement>(`#${READER_DIARY_FOCUS_ID}`) : rootRef.current;
    if (restoreDiary && navigation !== "POP") target?.scrollIntoView?.({ block: "center", behavior: "instant" });
    target?.focus({ preventScroll: true });
  }, [restoreDiary, navigation]);

  // 이 화면은 외부 감상 안내이며 원고 컷 계약이 없다. 안내문 스크롤이나
  // 종료를 독서 진도로 저장하지 않고, 기존 읽기 기록도 덮어쓰지 않는다.

  // Esc는 열린 패널부터 닫고, 패널이 없을 때 상세로 이동한다. M은 메뉴와 초점을 함께 전환한다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (settingsOpen || episodeDrawerOpen) {
          pendingPanelFocusRef.current = settingsOpen ? settingsToggleRef.current : episodeToggleRef.current;
          hiddenChromeFocusRef.current = null;
          setSettingsOpen(false);
          setEpisodeDrawerOpen(false);
          pokeChrome();
          return;
        }
        navigate(exitPath, { state: returnState });
        return;
      }
      const target = event.target;
      if (target instanceof Element && target.closest("input,textarea,select,[contenteditable='true']")) return;
      if (event.key === "[" && hasPrev) {
        event.preventDefault();
        navigate(titleEpisodeGuideHref(title.slug, previousEpisode, returnSearch), { state: originState });
        return;
      }
      if (event.key === "]" && hasNext) {
        event.preventDefault();
        navigate(titleEpisodeGuideHref(title.slug, nextEpisode, returnSearch), { state: originState });
        return;
      }
      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        toggleChrome();
        return;
      }
      pokeChrome();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, exitPath, returnState, pokeChrome, toggleChrome, settingsOpen, episodeDrawerOpen, hasPrev, hasNext, title.slug, previousEpisode, nextEpisode, returnSearch, originState]);

  const handleContentPointerDown = (event: React.PointerEvent) => {
    const target = event.target;
    if (target instanceof Element && target.closest("a,button,summary,input,select,textarea,[role='button']")) {
      pokeChrome();
      return;
    }
    toggleChrome();
  };

  const chromeClass = cn(
    "transition-opacity duration-300 motion-reduce:transition-none",
    chromeVisible ? "opacity-100" : "pointer-events-none opacity-0",
  );
  const episodeWindowStart = Math.max(0, publishedEpisodes.indexOf(episode) - 12);
  const quickEpisodes = publishedEpisodes.slice(episodeWindowStart, episodeWindowStart + 24);
  const chipClass = "reader-chip min-h-12 [min-block-size:3rem]! [min-inline-size:3rem]! rounded-full border px-3 font-semibold [word-break:keep-all]";

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-reader-theme={comfort.theme}
      data-reader-width={comfort.width}
      data-reader-focus={focusCalm ? "calm" : "default"}
      className="reader-reference-root min-h-[100dvh] outline-none"
    >
      {/* 상단 바 */}
      <header
        ref={headerRef}
        inert={!chromeVisible}
        aria-hidden={!chromeVisible}
        className={cn(
          "reader-chrome-bar fixed inset-x-0 top-0 z-40 border-b",
          chromeClass,
        )}
      >
        <span aria-hidden="true" className="reader-prism-hairline" />
        <div className={cn("mx-auto flex h-14 w-full items-center gap-2 px-3 sm:px-4", WIDTH_CLASSES[comfort.width])}>
          <RouterLink
            to={exitPath}
            state={returnState}
            aria-label={exitLabel}
            className={cn("reader-icon-btn shrink-0 rounded-full [word-break:keep-all]", returnEpisode === null
              ? "grid size-12 place-items-center"
              : "inline-flex min-h-12 items-center gap-0.5 px-2.5 text-xs font-semibold")}
          >
            <ChevronLeft size={20} className="shrink-0" aria-hidden />
            {returnEpisode !== null && <span className="max-w-[7rem] truncate [word-break:keep-all] min-[360px]:max-w-[9rem]">{exitLabel}</span>}
          </RouterLink>
          <span className="min-w-0 flex-1" />
          <button
            ref={settingsToggleRef}
            type="button"
            onClick={() => { setSettingsOpen((prev) => !prev); setEpisodeDrawerOpen(false); pokeChrome(); }}
            aria-expanded={settingsOpen}
            aria-label={bi("더보기", "More")}
            data-active={settingsOpen ? "true" : "false"}
            className="reader-icon-btn grid size-12 shrink-0 place-items-center rounded-full"
          >
            <MoreHorizontal size={22} aria-hidden />
          </button>
        </div>

        {/* 더보기: 이동 · 보기 설정 · 감상 이어가기 · 안내를 구분선과 그룹 제목으로 정돈한다. 원고가 없으므로 자동 스크롤은 제공하지 않는다. */}
        <div hidden={!settingsOpen} className={cn("reader-divider reader-more-panel mx-auto space-y-4 border-t px-4 py-4 [word-break:keep-all]", WIDTH_CLASSES[comfort.width])}>
          <div>
            <p className="reader-ink-muted mb-2 text-xs font-semibold [word-break:keep-all]">
              {bi("작품으로 이동", "Navigate title")}
            </p>
            <nav aria-label={bi("작품으로", "Back to the title")} className="reader-more-links">
              <RouterLink to={listPath} state={returnState} className="[word-break:keep-all]">{bi("회차 목록", "Episode list")}</RouterLink>
              <RouterLink to={detailPath} className="[word-break:keep-all]">{bi("작품 상세로", "Title details")}</RouterLink>
            </nav>
          </div>

          <div className="reader-divider border-t pt-3">
            <p className="reader-ink-muted mb-2 text-xs font-semibold [word-break:keep-all]">
              {bi("보기 · 공유 설정", "Display & sharing")}
            </p>
            <TitleReaderFocusRhythmBar slug={title.slug} episode={episode} focusCalm={focusCalm} onToggleFocusCalm={toggleFocusCalm} />
            <section
              aria-label={bi("뷰어 환경 설정", "Reader comfort settings")}
              className="reader-more-settings text-xs [word-break:keep-all]"
            >
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bi("배경 톤", "Background tone")}>
                  <span className="reader-ink-muted mr-1 font-semibold [word-break:keep-all]">{bi("배경 톤", "Tone")}</span>
                  {([
                    { id: "dark", label: bi("다크 기본", "Dark") },
                    { id: "oled", label: bi("순수 블랙", "OLED Black") },
                    { id: "sepia", label: bi("세피아", "Sepia") },
                    { id: "paper", label: bi("소프트 종이", "Soft Paper") },
                  ] as const).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={comfort.theme === item.id}
                      data-active={comfort.theme === item.id ? "true" : "false"}
                      onClick={() => updateComfort({ theme: item.id })}
                      className={chipClass}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bi("원고 폭", "Canvas width")}>
                  <span className="reader-ink-muted mr-1 font-semibold [word-break:keep-all]">{bi("원고 폭", "Width")}</span>
                  {([
                    { id: "narrow", label: bi("좁게 580px", "Narrow") },
                    { id: "standard", label: bi("표준 720px", "Standard") },
                    { id: "wide", label: bi("넓게 900px", "Wide") },
                  ] as const).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={comfort.width === item.id}
                      data-active={comfort.width === item.id ? "true" : "false"}
                      onClick={() => updateComfort({ width: item.id })}
                      className={chipClass}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bi("회차 공유 및 내보내기", "Share & export")}>
                  <button
                    type="button"
                    data-testid="title-reader-copy-link"
                    onClick={copyEpisodeShareLink}
                    className={chipClass}
                  >
                    {copiedLink ? bi("회차 링크 복사됨", "Link copied") : bi("회차 링크 복사", "Copy episode link")}
                  </button>
                  <button
                    type="button"
                    data-testid="title-reader-export-csv"
                    onClick={() =>
                      downloadTitleReaderEpisodesCsv({
                        title,
                        currentEpisode: episode,
                        publishedEpisodes,
                        theme: comfort.theme,
                        width: comfort.width,
                      })
                    }
                    className={chipClass}
                  >
                    {bi("회차 목록 CSV", "Episode list CSV")}
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div className="reader-divider border-t pt-3">
            <p className="reader-ink-muted mb-2 text-xs font-semibold [word-break:keep-all]">
              {bi("감상 이어가기", "Keep exploring")}
            </p>
            <TitleReaderReaBridgeCard title={title} episode={episode} reopen={Boolean(restoreDiary)} onOpenDiary={openDiary} />
            <TitleReaderImmersiveCreationBar refWork={title.slug} genre={title.genres[0]} />
          </div>

          <div className="reader-divider border-t pt-1">
            <ReaderPlatformNote linked={platformLink !== null} />
          </div>
        </div>
      </header>

      <div onPointerDown={handleContentPointerDown} className={cn("reader-reference-body mx-auto w-full px-4 pb-[calc(9rem+max(0px,var(--service-status-overlay-clearance,0px)))] max-md:pb-[calc(9rem+max(var(--site-float-base),var(--service-status-overlay-clearance,0px)))]", WIDTH_CLASSES[comfort.width])}>
        <ReaderPlatformNotice title={title} platformLink={platformLink} detailPath={detailPath}>
          {/* 회차 제목·날짜는 계약에 없어 작품 실데이터만 간결하게 표시한다. */}
          <section aria-label={bi("회차 정보", "Episode info")} className="reader-episode-context">
            <h1>{title.title}</h1>
            <p><strong>{currentEpisodeConfirmed
              ? formatI18nTemplate(bi("{v0}화", "Episode {v0}"), { v0: String(episode) })
              : bi("공식 감상 안내", "Official reading guide")}</strong>
              {currentEpisodeConfirmed && total != null && formatI18nTemplate(bi(" · 총 {v0}화", " · of {v0}"), { v0: String(total) })}
            </p>
          </section>
        </ReaderPlatformNotice>

        {trustSeal ? (
          <div className="mb-4">
            <ReaderTrustSealBadge seal={trustSeal.seal} liveStatus={trustSeal.liveStatus} />
          </div>
        ) : null}

        {publishedEpisodes.includes(episode) && !hasNext && (
          <p className="reader-ink-muted mb-4 text-center text-sm [word-break:keep-all]">
            {bi("확인된 공개 회차 중 마지막 회차예요", "This is the latest confirmed published episode")}
          </p>
        )}
      </div>

      {/* 하단 바 — 옮겨 갈 회차가 확인됐을 때만 둔다. */}
      {quickEpisodes.length > 0 && <footer
        ref={footerRef}
        inert={!chromeVisible}
        aria-hidden={!chromeVisible}
        className={cn(
          "reader-chrome-bar fixed inset-x-0 bottom-[max(0px,var(--service-status-overlay-clearance,0px))] max-md:bottom-[max(var(--site-float-base),var(--service-status-overlay-clearance,0px))] z-40 border-t",
          chromeClass,
        )}
      >
        {episodeDrawerOpen && (
          <section
            aria-label={bi("회차 빠른 이동 목록", "Quick episode drawer")}
            className={cn("reader-divider mx-auto border-b px-4 py-3 [word-break:keep-all]", WIDTH_CLASSES[comfort.width])}
          >
            <div className="reader-ink-muted mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold [word-break:keep-all]">{bi("회차 빠른 이동", "Quick episode jump")}</span>
              <RouterLink to={listPath} state={returnState} className="reader-icon-btn inline-flex min-h-12 items-center rounded-lg px-2 font-semibold underline-offset-4 hover:underline [word-break:keep-all]">
                {bi("전체 회차 상세 보기", "Full episode list")}
              </RouterLink>
            </div>
            <div data-scroll-chips className="flex gap-1.5 overflow-x-auto pb-1">
              {quickEpisodes.map((epNum) => {
                const isCurrent = epNum === episode;
                return (
                  <RouterLink
                    key={epNum}
                    to={titleEpisodeGuideHref(title.slug, epNum, returnSearch)}
                    state={originState}
                    aria-current={isCurrent ? "page" : undefined}
                    data-active={isCurrent ? "true" : "false"}
                    className="reader-chip inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-semibold tabular-nums [word-break:keep-all]"
                  >
                    {formatI18nTemplate(bi("{v0}화", "Ep.{v0}"), { v0: String(epNum) })}
                  </RouterLink>
                );
              })}
            </div>
          </section>
        )}
        <div className={cn("reader-navigation-controls mx-auto flex min-h-16 w-full items-center gap-1.5 px-3 sm:gap-2 sm:px-4", WIDTH_CLASSES[comfort.width])}>
          <button
            ref={episodeToggleRef}
            type="button"
            onClick={() => { setEpisodeDrawerOpen((prev) => !prev); setSettingsOpen(false); pokeChrome(); }}
            aria-expanded={episodeDrawerOpen}
            data-active={episodeDrawerOpen ? "true" : "false"}
            className="reader-chip inline-flex min-h-12 [min-block-size:3rem]! shrink-0 items-center rounded-full border px-3 text-xs font-semibold [word-break:keep-all]"
          >
            {bi("회차 선택", "Episodes")}
          </button>
          {hasPrev ? (
            <RouterLink
              to={titleEpisodeGuideHref(title.slug, previousEpisode, returnSearch)}
              state={originState}
              className="reader-icon-btn inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-sm font-medium"
            >
              <ChevronLeft size={17} aria-hidden />
              <span className="reader-episode-action-label">{bi("이전 화", "Prev")}</span>
            </RouterLink>
          ) : (
            <span
              aria-disabled="true"
              className="reader-ink-disabled inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-sm font-medium"
            >
              <ChevronLeft size={17} aria-hidden />
              <span className="reader-episode-action-label">{bi("이전 화", "Prev")}</span>
            </span>
          )}
          <span aria-hidden className="min-w-0 flex-1" />
          {hasNext ? (
            <RouterLink
              to={titleEpisodeGuideHref(title.slug, nextEpisode, returnSearch)}
              state={originState}
              className="reader-icon-btn inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-sm font-semibold"
            >
              <span className="reader-episode-action-label">{bi("다음 화", "Next")}</span>
              <ChevronRight size={17} aria-hidden />
            </RouterLink>
          ) : (
            <span
              aria-disabled="true"
              className="reader-ink-disabled inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-sm font-medium"
            >
              <span className="reader-episode-action-label">{bi("다음 화", "Next")}</span>
              <ChevronRight size={17} aria-hidden />
            </span>
          )}
        </div>
      </footer>}
    </div>
  );
}

function ReaderMessageShell({
  children,
  detailPath,
}: {
  children: React.ReactNode;
  detailPath: string | null;
}) {
  useBilingualI18nRevision();
  return (
    <div className="reader-reference-root grid min-h-[100dvh] place-items-center px-4 py-16">
      <div className="w-full max-w-md">
        {children}
        {detailPath && (
          <Link
            href={detailPath}
            className="reader-outline-btn mt-5 inline-flex min-h-12 items-center rounded-full border px-5 text-sm font-semibold [word-break:keep-all]"
          >
            {bi("작품 상세로", "Title details")}
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * 웹툰 뷰어 — `/title/:slug/read/:episode`.
 *
 * 2026-10-05 실측으로 회차 컷·회차별 메타데이터 계약이 없어, 이 페이지는 시안의
 * 외부 감상 안내 셸(메뉴·회차 이동·보기 설정)을 제공하고
 * 컷 자리는 정직한 빈 상태로 둔다. 작품 자체가 없는 경우와 회차 번호가 잘못된
 * 경우를 구분해 안내한다.
 */
export function TitleReaderPage() {
  useBilingualI18nRevision();
  const { showAvailability } = useAppConfig();
  const { slug, episode: episodeParam } = useParams();
  const requestedDetailPath = slug ? `/title/${encodeURIComponent(slug)}` : null;
  const titleApiUrl = slug ? `/api/titles/${encodeURIComponent(slug)}` : null;
  const resource = useApiResource<ReaderTitleResponse>(
    titleApiUrl,
    catalogStatusText("catalog.status.titleReader.loadFailed", "작품 정보를 불러오지 못했어요."),
  );
  const { data, loading, error, notFound, reload } = useLocalCatalogFallback(titleApiUrl, resource);
  const title = data?.title;
  const episodeNumber =
    episodeParam != null && /^\d+$/u.test(episodeParam) ? Number(episodeParam) : Number.NaN;
  const episodeValid = Number.isInteger(episodeNumber) && episodeNumber >= 1;
  const episodes = resolveTitleEpisodes(data);
  const currentEpisode = episodes?.find((item) => item.number === episodeNumber);
  const diaryMatches = episodes?.filter((item) => item.number === episodeNumber);
  const diaryEpisode = diaryMatches?.length === 1 && diaryMatches[0]?.status !== "scheduled" ? episodeNumber : null;
  useDocumentTitle(
    title && episodeValid
      ? currentEpisode ? `${title.title} ${episodeNumber}화` : `${title.title} · ${bi("공식 감상 안내", "Official reading guide")}`
      : title?.title,
  );

  if (loading) {
    return (
      <ReaderMessageShell detailPath={requestedDetailPath}>
        <div className="flex w-full flex-col gap-4" role="status" aria-label={bi("불러오는 중", "Loading")}>
          <div className="reader-skeleton-block h-28" />
          <div className="reader-skeleton-block h-40" />
        </div>
      </ReaderMessageShell>
    );
  }

  if ((notFound || !data) && !error) return <TitleNotFound slug={slug} />;

  if (error || !data || !title) {
    return (
      <ReaderMessageShell detailPath={requestedDetailPath}>
        <ErrorState
          className="[&>button]:[min-block-size:3rem]!"
          title={bi("작품을 불러오지 못했어요", "Couldn't load this title")}
          message={error}
          onRetry={reload}
        />
      </ReaderMessageShell>
    );
  }

  const detailPath = `/title/${encodeURIComponent(title.slug)}`;
  const publishedEpisodes = [...new Set((episodes ?? []).filter((episode) => episode.status !== "scheduled").map((episode) => episode.number))];
  const latestPublishedEpisode = publishedEpisodes.at(-1);
  const total = resolveTotalEpisodes(title, episodes);

  if (!episodeValid || (total != null && episodeNumber > total)) {
    return (
      <ReaderMessageShell detailPath={detailPath}>
        <h1 className="text-xl font-bold [word-break:keep-all]">{bi("없는 회차예요", "This episode doesn't exist")}</h1>
        <p className="reader-ink-muted mt-2 text-sm leading-relaxed [word-break:keep-all]">
          {total != null
            ? formatI18nTemplate(
                bi("이 작품의 회차 정보는 {v0}화까지 연결돼 있어요.", "Episode information is connected up to episode {v0}."),
                { v0: String(total) },
              )
            : bi(
                "회차 번호가 올바르지 않아요. 작품 상세의 회차 안내에서 다시 들어와 주세요.",
                "That episode number isn't valid. Please come back through the title page.",
              )}
        </p>
        {latestPublishedEpisode != null && (
          <Link
            href={`/title/${encodeURIComponent(title.slug)}/read/${latestPublishedEpisode}`}
            className="reader-cta-btn mt-5 inline-flex min-h-12 items-center rounded-full px-5 text-sm font-bold"
          >
            {formatI18nTemplate(bi("마지막 화({v0}화)로", "Go to the latest (ep. {v0})"), {
              v0: String(latestPublishedEpisode),
            })}
          </Link>
        )}
      </ReaderMessageShell>
    );
  }

  if (currentEpisode?.status === "scheduled") {
    return (
      <ReaderMessageShell detailPath={detailPath}>
        <h1 className="text-xl font-bold [word-break:keep-all]">
          {formatI18nTemplate(bi("{v0}화는 아직 공개 전이에요", "Episode {v0} isn't out yet"), {
            v0: String(episodeNumber),
          })}
        </h1>
        <p className="reader-ink-muted mt-2 text-sm leading-relaxed [word-break:keep-all]">
          {bi(
            "공개 예정인 회차예요. 공개 여부와 감상 경로는 공식 플랫폼에서 확인해 주세요.",
            "This episode is scheduled. Check its release and reading options on the official platform.",
          )}
        </p>
      </ReaderMessageShell>
    );
  }

  const platformLink = (() => {
    const primary = resolveExternalPlatformGuide(title.availability, { availabilityVisible: showAvailability }).primary;
    return primary ? { name: PLATFORMS[primary.platformId]?.name ?? primary.platformId, href: primary.href } : null;
  })();

  return (
    <ReaderShell
      key={`${title.slug}:${episodeNumber}`}
      title={title}
      episode={episodeNumber}
      total={total}
      platformLink={platformLink}
      publishedEpisodes={publishedEpisodes}
      diaryEpisode={diaryEpisode}
    />
  );
}
