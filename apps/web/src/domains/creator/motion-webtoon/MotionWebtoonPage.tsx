/**
 * 모션 웹툰 페이지 (`/studio/motion-webtoon`).
 *
 * MotionWebtoonEditor를 호스팅하고 회차·컷 이미지를 SQLite/CAS에 자동 저장한다.
 * 공유 링크(#motion-episode=<id>)로 들어오면 저장된 회차를 복원한다.
 */

import { Check, FileSpreadsheet, House, Layers3, Library, Link2, Megaphone, Network, PenTool, Send, Smile } from "lucide-react";
import type { JSX } from "react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { TUCKED_FOLD, openTuckedFold } from "@/shared/components/scene/tucked-fold";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { cn } from "@/shared/lib/utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { MotionWebtoonEditor } from "./MotionWebtoonEditor";
import { MotionDeviceEpisodeLoader } from "./MotionDeviceEpisodeLoader";
import { MotionWebtoonFlowMusicPanel } from "./MotionWebtoonFlowMusicPanel";
import { MotionWebtoonVisualHeroStrip } from "./MotionWebtoonVisualHeroStrip";
import { MotionCustomBgmContext, type MotionCustomBgmPcm } from "./motion-webtoon-flow-music";
import { useMotionEpisodeAutosave } from "./use-motion-episode-autosave";
import { MotionWebtoonSeriesManagerBar } from "./MotionWebtoonSeriesManagerBar";
import { CloudCreditHubDisclosure } from "../generative/CloudCreditHubDisclosure";
import {
  STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT,
  peekPendingMotionSeasonArcSeed,
} from "../editorial-remix/pacing/motion-season-arc-bridge";
import type { MotionAspectRatioId } from "./motion-webtoon-aspect-safezone";
import {
  buildMotionEpisodeCueSheetCsv,
  parseMotionAspectParam,
  parseMotionRigParams,
} from "./motion-webtoon-cuesheet-csv";
import { MOTION_WEBTOON_UI_LABELS } from "./motion-webtoon-labels";
import {
  createMotionId,
  type MotionEpisode,
} from "./motion-webtoon-model";
import {
  loadLastEpisodeId,
  loadMotionEpisode,
  parseShareHashId,
  saveMotionEpisode,
} from "./motion-webtoon-storage";
import "./motion-webtoon.css";

const LazyStudioScenarioNodeWorkbench = lazyRetry(
  () => import("./StudioScenarioNodeWorkbench").then((module) => ({ default: module.StudioScenarioNodeWorkbench })),
  "StudioScenarioNodeWorkbench",
);

const LazyMotionInteractiveDirectorPanel = lazyRetry(
  () => import("./MotionInteractiveDirectorPanel").then((module) => ({
    default: module.MotionInteractiveDirectorPanel,
  })),
  "MotionInteractiveDirectorPanel",
);
const LazyMotionWebtoonAnimeToonWizard = lazyRetry(
  () => import("./MotionWebtoonAnimeToonWizard").then((module) => ({
    default: module.MotionWebtoonAnimeToonWizard,
  })),
  "MotionWebtoonAnimeToonWizard",
);

const MOTION_STUDIO_NAV_LINKS = [
  { href: "/studio", icon: House, ko: "내 작업실", en: "Studio Home" },
  { href: "/studio/easy-comic", icon: Smile, ko: "쉬운 웹툰", en: "Easy Comic" },
  { href: "/studio/canvas", icon: PenTool, ko: "프로 캔버스", en: "Pro Canvas" },
  { href: "/showcase/promo", icon: Megaphone, ko: "홍보 쇼케이스", en: "Promo Showcase" },
  { href: "/studio/publish", icon: Send, ko: "작품 출고", en: "Publish" },
] as const;

/** 쪽 머리 더보기에 덧붙일 이웃 작업실들. */
function useMotionStudioItems(isKo: boolean): MoreItem[] {
  const inRouter = useInRouterContext();
  return MOTION_STUDIO_NAV_LINKS.map((item) => ({
    label: isKo ? item.ko : item.en,
    icon: item.icon,
    ...(inRouter ? { to: item.href } : { href: item.href }),
  }));
}

function MotionStudioNavBar({
  lang,
  testId,
}: {
  lang: string;
  testId: string;
}): JSX.Element {
  const inRouter = useInRouterContext();
  const isKo = lang.startsWith("ko");
  const navLabel = isKo ? "다음 작업실로 이동" : "Continue to studio destinations";
  const linkClass =
    "inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

  return (
    <nav
      aria-label={navLabel}
      data-testid={testId}
      className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel px-4 py-3"
    >
      <span className="mr-1 text-xs font-semibold text-fg-2 [word-break:keep-all]">
        {isKo ? "작업 이어가기" : "Next step"}
      </span>
      {MOTION_STUDIO_NAV_LINKS.map((item) => {
        const label = isKo ? item.ko : item.en;
        return inRouter ? (
          <Link key={item.href} href={item.href} className={linkClass}>
            {label}
          </Link>
        ) : (
          <a key={item.href} href={item.href} className={linkClass}>
            {label}
          </a>
        );
      })}
    </nav>
  );
}

const L = MOTION_WEBTOON_UI_LABELS;

const SCROLL_RIGS = [
  { id: "zdepth-5layer-parallax", ko: "5레이어 Z-Depth 패럴랙스", en: "5-Layer Z-Depth Parallax" },
  { id: "spring-balloon-physics", ko: "스프링 말풍선 물리", en: "Spring Balloon Physics" },
  { id: "camera-shake-haptic", ko: "카메라 셰이크·햅틱 연출", en: "Camera Shake & Haptic Cue" },
] as const;

const SYNC_PACINGS = [
  { id: "scroll-velocity-1to1", ko: "스크롤 속도 1:1 동기화", en: "1:1 Scroll Velocity Sync" },
  { id: "viewport-dwell-trigger", ko: "뷰포트 체류 트리거", en: "Viewport Dwell Trigger" },
  { id: "reduced-motion-safe", ko: "모션 감소 안전 폴백", en: "Reduced-Motion Safe Fallback" },
] as const;

type PageNotice =
  | { readonly kind: "restored" }
  | { readonly kind: "share-not-found" }
  | { readonly kind: "resumed" }
  | null;

function createEmptyEpisode(): MotionEpisode {
  const characterId = createMotionId("char");
  return {
    id: createMotionId("episode"),
    titleKo: "새 회차",
    titleEn: "New episode",
    characters: [
      { id: characterId, nameKo: "주인공", nameEn: "Hero", presetId: "narrator" },
    ],
    cuts: [],
  };
}

interface InitialState {
  readonly episode: MotionEpisode;
  readonly notice: PageNotice;
  /** 공유 회차 복원 저장이 실패했으면 처음부터 저장 실패 안내를 띄운다. */
  readonly saveFailed: boolean;
}

/** 첫 렌더에서 한 번만 초기 상태를 계산한다 (해시 파싱·복원). */
function resolveInitialState(): InitialState {
  if (typeof window === "undefined") {
    return { episode: createEmptyEpisode(), notice: null, saveFailed: false };
  }
  const shareId = parseShareHashId(window.location.hash);
  if (shareId) {
    const shared = loadMotionEpisode(shareId);
    // 해시는 한 번 소비하고 지운다 — 새로고침해도 복원 공지가 반복되지 않는다.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (shared) {
      const saved = saveMotionEpisode(shared);
      return { episode: shared, notice: { kind: "restored" }, saveFailed: !saved };
    }
    const lastId = loadLastEpisodeId();
    const last = lastId ? loadMotionEpisode(lastId) : null;
    return { episode: last ?? createEmptyEpisode(), notice: { kind: "share-not-found" }, saveFailed: false };
  }
  const lastId = loadLastEpisodeId();
  const last = lastId ? loadMotionEpisode(lastId) : null;
  if (last) {
    return { episode: last, notice: { kind: "resumed" }, saveFailed: false };
  }
  return { episode: createEmptyEpisode(), notice: null, saveFailed: false };
}

export function MotionWebtoonPage(): JSX.Element {
  const [deviceEpisodeId, setDeviceEpisodeId] = useState(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("deviceEpisode"));
  if (deviceEpisodeId) return <MotionDeviceEpisodeLoader episodeId={deviceEpisodeId} onOpenLocal={() => {
    const params = new URLSearchParams(window.location.search); params.delete("deviceEpisode");
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
    setDeviceEpisodeId(null);
  }}>{(episode) => <MotionWebtoonPageContent key={episode.id} deviceEpisode={episode} />}</MotionDeviceEpisodeLoader>;
  return <MotionWebtoonPageContent />;
}

function MotionWebtoonPageContent({ deviceEpisode }: { readonly deviceEpisode?: MotionEpisode }): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const initialSearch = typeof window !== "undefined" ? window.location.search : "";
  const initialRigParams = parseMotionRigParams(initialSearch);
  const [scrollRig, setScrollRig] = useState<(typeof SCROLL_RIGS)[number]["id"]>(initialRigParams.scrollRig);
  const [syncPacing, setSyncPacing] = useState<(typeof SYNC_PACINGS)[number]["id"]>(initialRigParams.syncPacing);
  const [aspectRatio, setAspectRatio] = useState<MotionAspectRatioId>(() => parseMotionAspectParam(initialSearch));
  const [initialScenarioExpanded] = useState<boolean>(
    () => typeof window !== "undefined" && window.location.hash === "#scenario-node-studio",
  );
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const activeRig = SCROLL_RIGS.find((item) => item.id === scrollRig) ?? SCROLL_RIGS[0];
  const activePacing = SYNC_PACINGS.find((item) => item.id === syncPacing) ?? SYNC_PACINGS[0];
  useDocumentTitle(t("모션 웹툰", "Motion webtoon"));
  const [initial] = useState<InitialState>(() => deviceEpisode ? { episode: deviceEpisode, notice: { kind: "resumed" }, saveFailed: false } : resolveInitialState());
  const [notice, setNotice] = useState<PageNotice>(initial.notice);
  // 애니툰 위저드·시즌 매니저가 연 회차 — 동일 회차 ID 재복원 시에도 에디터가 갱신되도록 시퀀스를 함께 키에 둔다.
  const [openedDraft, setOpenedDraft] = useState<MotionEpisode | null>(null);
  const [editorSessionSeq, setEditorSessionSeq] = useState(0);
  const [liveEpisode, setLiveEpisode] = useState<MotionEpisode>(initial.episode);
  const [customBgmAudio, setCustomBgmAudio] = useState<MotionCustomBgmPcm | null>(null);
  const [musicSessionSeq, setMusicSessionSeq] = useState(0);
  const musicSessionRef = useRef(0);
  const resetMusicSession = () => {
    // 렌더를 기다리는 이전 비동기 디코딩에서도 새 세션에 쓰지 못한다.
    musicSessionRef.current += 1;
    setMusicSessionSeq(musicSessionRef.current);
    setCustomBgmAudio(null);
  };
  // 자동 저장이 실패하면(저장 공간 부족·비공개 모드) 사라지지 않는 안내로 알린다.
  const [initialSaveFailed, setInitialSaveFailed] = useState(initial.saveFailed);
  const autosave = useMotionEpisodeAutosave(initial.episode, {
    requireDevice: Boolean(deviceEpisode),
    onSaved: (episodeId, storage) => {
      setInitialSaveFailed(false);
      if (storage !== "device") return;
      const params = new URLSearchParams(window.location.search); params.set("deviceEpisode", episodeId);
      window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
    },
  });
  const saveFailed = autosave.state === "error" || initialSaveFailed;
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!notice) return;
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 8000);
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, [notice]);

  // 다른 작업실에서 시즌을 보내오면 받는 자리를 바로 펼친다.
  useEffect(() => {
    const revealSeries = () => {
      const fold = document.getElementById("motion-series");
      if (peekPendingMotionSeasonArcSeed() && fold instanceof HTMLDetailsElement) fold.open = true;
    };
    revealSeries();
    window.addEventListener(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT, revealSeries);
    return () => window.removeEventListener(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT, revealSeries);
  }, []);

  const latestEpisodeRef = useRef<MotionEpisode>(initial.episode);
  const flushPendingSave = (): void => { void autosave.flush(); };
  const handleChange = (episode: MotionEpisode): void => {
    if (episode.id !== latestEpisodeRef.current.id) resetMusicSession();
    latestEpisodeRef.current = episode;
    setLiveEpisode(episode);
    autosave.schedule(episode);
  };
  const openDraft = (episode: MotionEpisode): void => {
    const params = new URLSearchParams(window.location.search); params.delete("deviceEpisode");
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
    setOpenedDraft(episode);
    setEditorSessionSeq((value) => value + 1);
    // 동일 ID를 복원해도 새로운 편집 세션이므로 현재 음악을 해제한다.
    if (episode.id === latestEpisodeRef.current.id) resetMusicSession();
    setNotice(null);
    handleChange(episode);
  };

  const syncRigQuery = (
    nextRig: (typeof SCROLL_RIGS)[number]["id"],
    nextPacing: (typeof SYNC_PACINGS)[number]["id"],
    nextAspect: MotionAspectRatioId = aspectRatio,
  ): void => {
    const params = new URLSearchParams(window.location.search);
    params.set("rig", nextRig);
    params.set("pacing", nextPacing);
    params.set("aspect", nextAspect);
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  };

  const handleAspectRatioChange = (nextAspect: MotionAspectRatioId): void => {
    setAspectRatio(nextAspect);
    syncRigQuery(scrollRig, syncPacing, nextAspect);
  };

  const handleCueSheetSessionImport = (session: {
    readonly aspectRatio: MotionAspectRatioId | null;
    readonly scrollRig: (typeof SCROLL_RIGS)[number]["id"] | null;
    readonly syncPacing: (typeof SYNC_PACINGS)[number]["id"] | null;
  }): void => {
    const nextRig = session.scrollRig ?? scrollRig;
    const nextPacing = session.syncPacing ?? syncPacing;
    const nextAspect = session.aspectRatio ?? aspectRatio;
    setScrollRig(nextRig);
    setSyncPacing(nextPacing);
    setAspectRatio(nextAspect);
    syncRigQuery(nextRig, nextPacing, nextAspect);
  };

  const handleCopyMotionShareLink = async (): Promise<void> => {
    const ep = latestEpisodeRef.current;
    if (!await autosave.flush()) return;
    // 처음 열린 빈 회차도 링크를 복사하기 전에 저장한다.
    if (autosave.state === "saved" && !new URLSearchParams(window.location.search).has("deviceEpisode") && !saveMotionEpisode(ep)) {
      autosave.schedule(ep);
      if (!await autosave.flush()) return;
    }
    if (latestEpisodeRef.current !== ep) return;
    const params = new URLSearchParams(window.location.search);
    params.set("rig", scrollRig);
    params.set("pacing", syncPacing);
    params.set("aspect", aspectRatio);
    const shareUrl = `${window.location.origin}${window.location.pathname}?${params.toString()}#motion-episode=${encodeURIComponent(ep.id)}`;
    const ok = await copyText(shareUrl);
    toast(ok ? pickLang("링크를 복사했어요", "Link copied") : pickLang("링크를 복사하지 못했어요", "Couldn't copy the link"), { tone: ok ? "success" : "error" });
    if (ok) {
      setCopiedShareLink(true);
      window.setTimeout(() => setCopiedShareLink(false), 2000);
    }
  };

  const handleExportCueSheetCsv = (): void => {
    const ep = latestEpisodeRef.current;
    const csv = buildMotionEpisodeCueSheetCsv(ep, scrollRig, syncPacing, { aspectRatio });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-motion-cuesheet-${ep.id}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const studioItems = useMotionStudioItems(lang.startsWith("ko"));

  const noticeText = (current: Exclude<PageNotice, null>): string => {
    switch (current.kind) {
      case "restored":
        return t(L.pageRestoredNotice.titleKo, L.pageRestoredNotice.titleEn);
      case "share-not-found":
        return t(L.pageShareNotFound.titleKo, L.pageShareNotFound.titleEn);
      case "resumed":
        return t(L.pageResumeNotice.titleKo, L.pageResumeNotice.titleEn);
    }
  };

  return (
    <div className="mw-page">
      <MotionCustomBgmContext.Provider value={customBgmAudio}>
        <MotionWebtoonEditor
          aspectRatio={aspectRatio}
          onAspectRatioChange={handleAspectRatioChange}
          onCueSheetSessionImport={handleCueSheetSessionImport}
          key={`${openedDraft?.id ?? initial.episode.id}:${editorSessionSeq}`}
          initialEpisode={openedDraft ?? initial.episode}
          onChange={handleChange}
          headMore={[
            { id: "story", label: pickLang("이야기로 만들기", "Create from a story"), icon: Network, opensPanel: true, onSelect: () => openTuckedFold("motion-story") },
            { id: "series", label: pickLang("회차와 시즌", "Episodes and season"), icon: Library, opensPanel: true, onSelect: () => openTuckedFold("motion-series") },
            { id: "staging", label: pickLang("깊이·음악·더빙", "Depth, music and dubbing"), icon: Layers3, opensPanel: true, onSelect: () => openTuckedFold("motion-staging") },
            { id: "share", label: copiedShareLink ? pickLang("공유 링크 복사됨", "Share Link Copied") : pickLang("회차 공유 링크 복사", "Copy Episode Share Link"), icon: copiedShareLink ? Check : Link2, onSelect: () => { void handleCopyMotionShareLink(); } },
            { id: "cue-csv", label: pickLang("연출 큐시트 CSV", "Export Cue Sheet CSV"), icon: FileSpreadsheet, onSelect: handleExportCueSheetCsv },
            ...studioItems,
          ]}
          headNotice={(
            <>
              {notice && (
                <p className="mw-page-notice" role="status">
                  {noticeText(notice)}
                </p>
              )}
              {saveFailed && (
                <div className="mw-page-notice mw-page-notice-warn space-y-2 [word-break:keep-all]" role="alert"><p>
                  {t(
                    "이 브라우저에 자동 저장하지 못했어요. 작업은 이 탭을 닫기 전까지만 유지돼요. 저장 공간이나 비공개 모드 설정을 확인해 주세요.",
                    "Couldn't autosave in this browser. Your work stays only until this tab closes — check storage space or private-mode settings.",
                  )}</p><button type="button" className="min-h-11 min-w-11 rounded-lg border border-current px-3 text-sm" onClick={() => { void autosave.retry(); }}>{t("다시 저장", "Retry saving")}</button>
                </div>
              )}
              {autosave.state !== "error" && (
                <PageExtra>
                  <p className="m-0 text-sm text-fg-2 [word-break:keep-all]" role="status" data-testid="motion-episode-save-status">{autosave.state === "saved" ? t("현재 편집 내용이 저장됐어요.", "Current edits are saved.") : t("회차를 저장하고 있어요.", "Saving the episode.")}</p>
                </PageExtra>
              )}
            </>
          )}
        />
      </MotionCustomBgmContext.Provider>
      <Suspense fallback={null}>
        <LazyMotionWebtoonAnimeToonWizard
          onOpenDraft={openDraft}
        />
      </Suspense>
      <SiteDisclosure id="motion-series" title={pickLang("회차와 시즌", "Episodes and season")} icon={Library} className={cn(TUCKED_FOLD, "mt-4")}>
      <MotionWebtoonSeriesManagerBar
        currentEpisode={liveEpisode}
        aspectRatio={aspectRatio}
        scrollRig={scrollRig}
        syncPacing={syncPacing}
        onFlushPendingSave={flushPendingSave}
        onOpenEpisode={(restored) => {
          openDraft(restored.episode);
          if (restored.aspectRatio || restored.scrollRig || restored.syncPacing) {
            handleCueSheetSessionImport({
              aspectRatio: restored.aspectRatio ?? null,
              scrollRig: restored.scrollRig ?? null,
              syncPacing: restored.syncPacing ?? null,
            });
          }
        }}
      />
      </SiteDisclosure>
      <SiteDisclosure id="motion-staging" title={pickLang("깊이·음악·더빙", "Depth, music and dubbing")} icon={Layers3} className={cn(TUCKED_FOLD, "mt-4")}>
      <details className="mx-auto mt-3 max-w-[80rem] shrink-0 rounded-2xl border border-line bg-card px-4"><summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-fg">{pickLang("스크롤·깊이 고급 설정", "Advanced scroll and depth settings")}</summary><section
        data-testid="motion-webtoon-rea-parallax-bar"
        data-own-control-size=""
        aria-label={pickLang("모션 웹툰 패럴랙스 및 스크롤 리그 워크벤치", "Motion Webtoon Parallax & Scroll Rig Workbench")}
        className="pb-4 pt-1"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="block font-mono text-xs font-semibold text-pigment-3d">
              {pickLang("모션 웹툰 · 스크롤 패럴랙스 리그", "Motion Webtoon · Scroll Parallax Rig")}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 68 34" fill="none" aria-hidden="true" className="h-8 w-[68px] shrink-0 text-fg">
              <rect x="3" y="4" width="22" height="24" rx="3" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
              <rect x="11" y="5.5" width="22" height="24" rx="3" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" />
              <rect x="19" y="7" width="22" height="24" rx="3" fill="var(--color-accent)" fillOpacity="0.16" stroke="var(--color-accent)" strokeWidth="1.2" />
              <rect x="27" y="8.5" width="22" height="24" rx="3" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" />
              <rect x="35" y="10" width="22" height="24" rx="3" fill="var(--color-accent)" fillOpacity="0.24" stroke="var(--color-accent)" strokeWidth="1.3" />
              <path d="M58 17h7m-2-2.5 2.5 2.5-2.5 2.5" stroke="var(--color-accent)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="rounded-lg bg-raised/65 px-3 py-1.5 font-mono text-xs text-fg-2">
              {pickLang(
                "다층 깊이감(패럴랙스) · 스프링 말풍선 · 컷 전환 엔진",
                "Multi-Layer Z-Depth Parallax · Spring Balloons · Cut Transitions",
              )}
            </span>
          </div>
        </div>
        <div
          role="group"
          aria-label={pickLang("스크롤 리그 프리셋", "Scroll Rig Presets")}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("스크롤 리그:", "Scroll Rig:")}
          </span>
          {SCROLL_RIGS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`motion-rea-rig-${item.id}`}
              aria-pressed={scrollRig === item.id}
              onClick={() => { setScrollRig(item.id); syncRigQuery(item.id, syncPacing); }}
              className={
                scrollRig === item.id
                  ? "min-h-11 min-w-11 rounded-xl bg-[var(--spectrum-pigment-3d-soft)] px-3.5 py-2 text-xs font-semibold text-pigment-3d ring-1 ring-inset ring-[var(--spectrum-pigment-3d-border)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 min-w-11 rounded-xl bg-raised/65 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {pickLang(item.ko, item.en)}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={pickLang("동기화 페이싱 프리셋", "Sync Pacing Presets")}
          className="mt-2 flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("동기화 페이싱:", "Sync Pacing:")}
          </span>
          {SYNC_PACINGS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`motion-rea-pacing-${item.id}`}
              aria-pressed={syncPacing === item.id}
              onClick={() => { setSyncPacing(item.id); syncRigQuery(scrollRig, item.id); }}
              className={
                syncPacing === item.id
                  ? "min-h-11 min-w-11 rounded-xl bg-[var(--spectrum-pigment-draw-soft)] px-3.5 py-2 text-xs font-semibold text-pigment-draw ring-1 ring-inset ring-[var(--spectrum-pigment-draw-border)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 min-w-11 rounded-xl bg-raised/65 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {pickLang(item.ko, item.en)}
            </button>
          ))}
        </div>
        <p
          data-testid="motion-webtoon-rea-status"
          aria-live="polite"
          className="mt-3 rounded-xl bg-raised/65 px-3 py-1.5 font-mono text-xs text-fg-2"
        >
          {pickLang(
            `리그: ${activeRig.ko} (${scrollRig}) · 페이싱: ${activePacing.ko} (${syncPacing})`,
            `Rig: ${activeRig.en} (${scrollRig}) · Pacing: ${activePacing.en} (${syncPacing})`,
          )}
        </p>
      </section></details>
      <MotionWebtoonVisualHeroStrip
        aspectRatio={aspectRatio}
        scrollRig={scrollRig}
        cutCount={liveEpisode.cuts.length}
        onSelectScrollRig={(nextRig) => {
          setScrollRig(nextRig);
          syncRigQuery(nextRig, syncPacing);
        }}
      />
      <MotionWebtoonFlowMusicPanel
        key={musicSessionSeq}
        episode={liveEpisode}
        customBgmAudio={customBgmAudio}
        onCustomBgmChange={(bgm) => {
          if (musicSessionRef.current === musicSessionSeq) setCustomBgmAudio(bgm);
        }}
      />
      <Suspense fallback={null}>
        <LazyMotionInteractiveDirectorPanel episode={liveEpisode} />
      </Suspense>
      </SiteDisclosure>
      <SiteDisclosure id="motion-story" title={pickLang("이야기로 만들기", "Create from a story")} icon={Network} className={cn(TUCKED_FOLD, "mt-4")} defaultOpen={initialScenarioExpanded}>
      <Suspense fallback={null}>
        <LazyStudioScenarioNodeWorkbench
          onOpenDraft={openDraft}
          defaultExpanded={initialScenarioExpanded}
        />
      </Suspense>
      <CloudCreditHubDisclosure dataTestId="motion-cloud-credit-hub" className="mt-4" />
      <MotionStudioNavBar lang={lang} testId="motion-webtoon-footer-nav" />
      </SiteDisclosure>
    </div>
  );
}
