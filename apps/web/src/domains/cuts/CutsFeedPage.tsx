/**
 * 컷츠 피드 — 세로형 숏폼 피드 (`/cuts`).
 *
 * 스크롤 스냅으로 한 번에 하나의 클립을 보여주고, 화면에 들어온 클립만
 * 자동 재생한다(음소거 시작). 둘러보기는 로그인 없이 가능하고,
 * 좋아요·공유는 로그인한 사용자만 할 수 있다(게스트는 로그인 유도).
 * 조회수는 1.5초 이상 시청했을 때 한 번만 집계한다.
 */

import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { BookOpen, ChevronDown, Clapperboard, Coins, Eye, Heart, Share2, Shuffle } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { LoadingState } from "@/shared/components/LoadingState";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";

import { CutsFandomCoCreationBar } from "./CutsFandomCoCreationBar";
import { CutsPlayer, type CutsDubbingMode, type CutsMotionEngineMode } from "./CutsPlayer";
import { CutsReactionBurstRail } from "./CutsReactionBurstRail";
import { CutsRemixBadge } from "./CutsRemixBadge";
import { countFanRemixes, isClipRemixAllowed, resolveRemixAllowed, selectFanRemixes } from "./cuts-remix";
import { getCutsRhythmPreset, type CutsRhythmPresetId } from "./cuts-rhythm-director";
import { isRewardEligibleClip } from "./cuts-rewards";
import { buildSeedClips, DEMO_EPISODES, isDemoCutsTitleId } from "./cuts-seed";
import { formatCutsCount, useCutsHydrated, useCutsStore } from "./cuts-store";
import { formatClipDuration } from "./cuts-clip-builder";
import type { CutsClip } from "./cuts-types";

import "./cuts.css";

/** 조회수로 인정하는 최소 시청 시간 (ms). */
const VIEW_MIN_WATCH_MS = 1500;

/** 클립의 작품·대본 성격에 따라 4종 감정 템포 프리셋을 결정해 플레이어에 실제 연결한다. */
function resolveClipRhythmPreset(clip: CutsClip): CutsRhythmPresetId {
  if (clip.remix) return "impact";
  const corpus = `${clip.titleId} ${clip.title} ${clip.episodeTitle} ${clip.shots.map((s) => `${s.caption} ${s.narrationPlain}`).join(" ")}`;
  if (/추격|탐정|사건|출동|액션|전투|스릴|detective|chase/iu.test(corpus)) return "chase";
  if (/심야|빗소리|밤|여운|마지막|고독|이별|midnight|linger/iu.test(corpus)) return "linger";
  if (/반전|충격|비밀|폭발|각성|impact/iu.test(corpus)) return "impact";
  return "flutter";
}

function CutsFeedItem({
  clip,
  active,
  muted,
  onToggleMute,
  registerItemRef,
  remixAllowed,
  fanRemixCount,
  motionEngine,
  dubbingMode,
}: Readonly<{
  clip: CutsClip;
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  registerItemRef: (clipId: string, element: HTMLElement | null) => void;
  /** 원작자가 팬 리믹스를 허용한 작품일 때만 true — 꺼져 있으면 진입 자체를 그리지 않는다. */
  remixAllowed: boolean;
  /** 이 작품의 팬 리믹스 수 (0이면 목록 링크를 그리지 않는다). */
  fanRemixCount: number;
  motionEngine: CutsMotionEngineMode;
  dubbingMode: CutsDubbingMode;
}>) {
  const t = useBilingual("cuts");
  const actorId = useAuthActorId();
  const likedClipIds = useCutsStore((state) => state.likedClipIds);
  const toggleLike = useCutsStore((state) => state.toggleLike);
  const liked = likedClipIds.includes(clip.id);

  const handleLike = useCallback(() => {
    const result = toggleLike(clip.id, actorId);
    if (result.needsLogin) {
      requestAuthModalOpen({ reason: "protected-action", source: "cuts-like" });
    }
  }, [clip.id, actorId, toggleLike]);

  const [shareNotice, setShareNotice] = useState<"copied" | "failed" | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const flashShareNotice = useCallback((state: "copied" | "failed") => {
    setShareNotice(state);
    if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    shareTimerRef.current = window.setTimeout(() => setShareNotice(null), 2400);
  }, []);

  const handleShare = useCallback(async () => {
    const shareUrl = `${window.location.origin}/cuts?clip=${encodeURIComponent(clip.id)}`;
    const shareData = {
      title: `${clip.title} ${clip.episodeNumber}화 컷츠`,
      text: clip.episodeTitle,
      url: shareUrl,
    };
    setShareNotice(null);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        flashShareNotice("copied");
      } else {
        flashShareNotice("failed");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        flashShareNotice("failed");
      }
    }
  }, [clip.id, clip.title, clip.episodeNumber, clip.episodeTitle, flashShareNotice]);

  const rhythmPresetId = resolveClipRhythmPreset(clip);
  const rhythmPreset = getCutsRhythmPreset(rhythmPresetId);
  const rewardEligible = isRewardEligibleClip(clip);
  const isDemoSample = isDemoCutsTitleId(clip.titleId);
  const titleHref = isDemoSample
    ? `/cuts/studio?fromTitle=${encodeURIComponent(clip.titleId)}&ep=${clip.episodeNumber}`
    : `/title/${encodeURIComponent(clip.titleId)}`;

  const playerOverlay = (
    <div className="cuts-item__overlay">
      <div className="cuts-item__meta">
        <div className="cuts-item__title-row">
          <h2>
            <Link href={titleHref} className="cuts-item__title-link">
              {clip.title}
            </Link>
          </h2>
          {clip.remix ? <CutsRemixBadge clip={clip} /> : null}
          {isDemoSample ? (
            <span className="rounded border border-line bg-card px-1.5 py-0.5 text-xs font-semibold text-fg-2">
              {t("샘플 클립", "Sample clip")}
            </span>
          ) : null}
        </div>
        <p className="cuts-item__byline">
          {t("{{author}} · {{episode}}화 {{episodeTitle}}", "{{author}} · Ep.{{episode}} {{episodeTitle}}")
            .replace("{{author}}", clip.author)
            .replace("{{episode}}", String(clip.episodeNumber))
            .replace("{{episodeTitle}}", clip.episodeTitle)}
        </p>
        <div className="cuts-item__stats" aria-label={t("조회수", "Views")}>
          <span>{formatClipDuration(clip.durationMs)}</span>
          {isDemoSample ? null : <span><Eye size={13} aria-hidden="true" /> {formatCutsCount(clip.views)}</span>}
          {rewardEligible && !isDemoSample ? (
            <Link href="/cuts/rewards" className="cuts-item__fund">
              <Coins size={12} aria-hidden="true" /> {t("리워드 대상", "Reward fund")}
            </Link>
          ) : null}
          {fanRemixCount > 0 ? (
            <Link href={`/cuts?fanOf=${clip.titleId}`} className="cuts-item__remix-link">
              {t("리믹스 {{count}}", "{{count}} remixes").replace("{{count}}", String(fanRemixCount))}
            </Link>
          ) : null}
        </div>
        <CutsReactionBurstRail clipId={clip.id} />
      </div>
      <div className="cuts-item__actions">
        <button
          type="button"
          className={`cuts-action${liked ? " cuts-action--liked" : ""}`}
          onClick={handleLike}
          aria-pressed={liked}
          aria-label={liked ? t("좋아요 취소", "Unlike") : t("좋아요", "Like")}
        >
          <span className="cuts-action__icon"><Heart size={22} aria-hidden="true" fill={liked ? "currentColor" : "none"} /></span>
          {isDemoSample ? t("좋아요", "Like") : formatCutsCount(clip.likes)}
        </button>
        <button
          type="button"
          className="cuts-action"
          onClick={handleShare}
          aria-label={t("공유하기", "Share")}
        >
          <span className="cuts-action__icon"><Share2 size={22} aria-hidden="true" /></span>
          {t("공유", "Share")}
        </button>
        {shareNotice ? (
          <span role="status" className="cuts-action__notice">
            {shareNotice === "copied" ? t("링크를 복사했어요", "Link copied") : t("공유하지 못했어요", "Couldn't share")}
          </span>
        ) : null}
        {clip.remix ? (
          <Link
            href={clip.remix.originalHref}
            className="cuts-action"
            aria-label={t("원작 보러 가기", "View the original work")}
          >
            <span className="cuts-action__icon"><BookOpen size={22} aria-hidden="true" /></span>
            {t("원작", "Original")}
          </Link>
        ) : null}
        {remixAllowed ? (
          <Link
            href={`/cuts/studio?remixOf=${clip.titleId}:${clip.episodeNumber}`}
            className="cuts-action"
            aria-label={t("이 작품으로 리믹스 만들기", "Create a remix of this title")}
          >
            <span className="cuts-action__icon"><Shuffle size={22} aria-hidden="true" /></span>
            {t("리믹스", "Remix")}
          </Link>
        ) : null}
      </div>
    </div>
  );

  return (
    <article
      className="cuts-feed__item"
      aria-label={`${clip.title} ${clip.episodeNumber}화`}
      data-clip-id={clip.id}
      ref={(element) => registerItemRef(clip.id, element)}
    >
      <CutsPlayer
        clip={clip}
        active={active}
        muted={muted}
        onToggleMute={onToggleMute}
        rhythmPreset={rhythmPresetId}
        playbackRate={rhythmPreset.defaultRate}
        letterbox={rhythmPreset.defaultLetterbox}
        motionEngine={motionEngine}
        dubbingMode={dubbingMode}
        overlay={playerOverlay}
      />
    </article>
  );
}

export function CutsFeedPage() {
  const t = useBilingual("cuts");
  const clips = useCutsStore((state) => state.clips);
  const publishClip = useCutsStore((state) => state.publishClip);
  const recordView = useCutsStore((state) => state.recordView);
  const recordViewEvent = useCutsStore((state) => state.recordViewEvent);
  const flushSyncQueue = useCutsStore((state) => state.flushSyncQueue);
  const remixPolicyOverrides = useCutsStore((state) => state.remixPolicyOverrides);
  const bindCutsOwner = useCutsStore((state) => state.bindCutsOwner);
  const actorId = useAuthActorId();
  const [searchParams] = useSearchParams();

  // 좋아요·리믹스 정책은 계정 파티션 — 복원이 끝난 뒤 현재 계정으로 bind 한다.
  const cutsHydrated = useCutsHydrated();
  useEffect(() => {
    if (cutsHydrated) bindCutsOwner(actorId);
  }, [cutsHydrated, actorId, bindCutsOwner]);

  // 작품별 팬 리믹스 목록 필터 (?fanOf={titleId}) — 원작자 작품에서 들어오는 동선.
  const fanOf = searchParams.get("fanOf");
  const [feedCategory, setFeedCategory] = useState<"all" | "reward" | "remixable" | "popular">("all");
  const [motionEngine, setMotionEngine] = useState<CutsMotionEngineMode>("rive-statemachine");
  const [dubbingMode, setDubbingMode] = useState<CutsDubbingMode>("rask-heygen-130lang");
  const visibleClips = useMemo(() => {
    const base = fanOf ? selectFanRemixes(clips, fanOf) : clips;
    if (feedCategory === "reward") {
      return base.filter((clip) => isRewardEligibleClip(clip));
    }
    if (feedCategory === "remixable") {
      return base.filter((clip) => isClipRemixAllowed(clip, DEMO_EPISODES, remixPolicyOverrides));
    }
    if (feedCategory === "popular") {
      return [...base].sort((a, b) => b.likes * 3 + b.views - (a.likes * 3 + a.views));
    }
    return base;
  }, [clips, fanOf, feedCategory, remixPolicyOverrides]);
  const fanOfWork = useMemo(() => {
    if (!fanOf) return null;
    const fromRemix = clips.find((clip) => clip.remix?.titleId === fanOf)?.remix;
    if (fromRemix) return { title: fromRemix.title, author: fromRemix.author };
    const episode = DEMO_EPISODES.find((entry) => entry.titleId === fanOf);
    return episode ? { title: episode.title, author: episode.author } : null;
  }, [clips, fanOf]);
  const fanOfEpisode = useMemo(
    () => (fanOf ? DEMO_EPISODES.find((entry) => entry.titleId === fanOf) ?? null : null),
    [fanOf],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  // 저장소(IndexedDB) 하이드레이션이 끝나고 시드까지 확인한 뒤에만 피드를 연다.
  // 확인 전에 빈 상태를 그리면 첫 페인트에서 "클립이 없어요"가 깜빡이고,
  // 하이드레이션 전에 시드를 넣으면 복원된 클립과 순서가 뒤집힌다.
  const [feedReady, setFeedReady] = useState(false);
  // 시드 생성이 던지면 로딩 화면에 영원히 굳지 않도록 실패를 따로 들고 재시도를 연다.
  const [feedFailed, setFeedFailed] = useState(false);
  const [seedAttempt, setSeedAttempt] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef(new Map<string, HTMLElement>());
  const viewTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const ensureSeeded = () => {
      try {
        if (useCutsStore.getState().clips.length === 0) {
          // publishClip은 앞에 붙이므로 시드 순서를 유지하려면 뒤집어 넣는다.
          [...buildSeedClips()].reverse().forEach((clip) => publishClip(clip));
        }
      } catch {
        if (!cancelled) setFeedFailed(true);
        return;
      }
      if (!cancelled) {
        setFeedFailed(false);
        setFeedReady(true);
      }
    };
    if (useCutsStore.persist.hasHydrated()) {
      ensureSeeded();
      return () => {
        cancelled = true;
      };
    }
    const unsubscribe = useCutsStore.persist.onFinishHydration(ensureSeeded);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [publishClip, seedAttempt]);

  // 로그인하면 쌓인 전송 큐를 서버로 보낸다.
  useEffect(() => {
    if (actorId) {
      void flushSyncQueue();
    }
  }, [actorId, flushSyncQueue]);

  // 화면에 들어온 클립 감지 — 가장 많이 보이는 아이템을 활성화한다.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new IntersectionObserver(
      (entries) => {
        let best: { id: string; ratio: number } | null = null;
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.clipId;
          if (!id) continue;
          if (!best || entry.intersectionRatio > best.ratio) {
            best = { id, ratio: entry.intersectionRatio };
          }
        }
        if (best && best.ratio > 0.6) setActiveId(best.id);
      },
      { root: container, threshold: [0, 0.6, 1] },
    );
    itemRefs.current.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [visibleClips]);

  // 공유 링크(?clip=<id>)로 들어오면 해당 클립으로 바로 이동한다.
  const sharedClipId = searchParams.get("clip");
  const sharedScrollDoneRef = useRef(false);
  useEffect(() => {
    if (!feedReady || !sharedClipId || sharedScrollDoneRef.current) return;
    const element = itemRefs.current.get(sharedClipId);
    if (!element) return;
    sharedScrollDoneRef.current = true;
    setActiveId(sharedClipId);
    element.scrollIntoView({ block: "start" });
  }, [feedReady, sharedClipId, visibleClips]);

  // 1.5초 이상 시청한 클립만 조회수로 집계한다.
  useEffect(() => {
    if (viewTimerRef.current !== null) {
      window.clearTimeout(viewTimerRef.current);
      viewTimerRef.current = null;
    }
    if (!activeId) return;
    viewTimerRef.current = window.setTimeout(() => {
      recordView(activeId);
    }, VIEW_MIN_WATCH_MS);
    return () => {
      if (viewTimerRef.current !== null) {
        window.clearTimeout(viewTimerRef.current);
        viewTimerRef.current = null;
      }
    };
  }, [activeId, recordView]);

  // 리워드 정산용 시청 이벤트 — 클립이 바뀌거나 화면을 떠날 때, 실제로
  // 화면에 머문 시간을 원장에 남긴다. 유효 판정은 cuts-rewards 가드가 한다.
  const actorIdRef = useRef(actorId);
  actorIdRef.current = actorId;
  const watchRef = useRef<{ clipId: string; startedAt: number } | null>(null);
  const flushWatchEvent = useCallback(() => {
    const current = watchRef.current;
    watchRef.current = null;
    if (!current) return;
    const clip = useCutsStore.getState().getClip(current.clipId);
    if (!clip) return;
    const watchedMs = Date.now() - current.startedAt;
    if (watchedMs < 500) return;
    recordViewEvent({
      clipId: current.clipId,
      viewerKey: actorIdRef.current ?? "guest:local",
      watchedMs,
      durationMs: clip.durationMs,
      viewedAt: new Date().toISOString(),
    });
  }, [recordViewEvent]);

  useEffect(() => {
    flushWatchEvent();
    if (activeId) {
      watchRef.current = { clipId: activeId, startedAt: Date.now() };
    }
  }, [activeId, flushWatchEvent]);

  useEffect(() => () => flushWatchEvent(), [flushWatchEvent]);

  const scrollToClip = useCallback((direction: 1 | -1) => {
    const container = containerRef.current;
    if (!container) return;
    const currentIndex = visibleClips.findIndex((clip) => clip.id === activeId);
    const nextIndex = Math.min(
      visibleClips.length - 1,
      Math.max(0, currentIndex < 0 ? 0 : currentIndex + direction),
    );
    const element = itemRefs.current.get(visibleClips[nextIndex]?.id ?? "");
    element?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
  }, [visibleClips, activeId]);

  const toggleMute = useCallback(() => setMuted((value) => !value), []);

  // 키보드 탐색 — 위/아래 화살표로 클립 이동, M으로 음소거 토글. 입력 필드·모달 안에서 누른 키는
  // 가로채지 않는다(로그인 모달 입력의 커서 이동까지 막히던 문제).
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")
      ) {
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        scrollToClip(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        scrollToClip(-1);
      } else if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [scrollToClip, toggleMute]);

  return (
    <div className="cuts-feed-shell" data-spectrum-domain="draw">
      <header className="cuts-feed__header">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <h1 className="cuts-feed__title shrink-0">{t("컷츠", "Cuts")}</h1>
          <div
            role="group"
            aria-label={t("피드 필터", "Feed filter")}
            className="flex min-w-0 flex-wrap items-center gap-2"
          >
            {(
              [
                { id: "all", label: t("전체 클립", "All clips") },
                { id: "reward", label: t("리워드 대상", "Reward eligible") },
                { id: "remixable", label: t("리믹스 가능", "Remixable") },
                { id: "popular", label: t("인기순", "Popular") },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                aria-pressed={feedCategory === chip.id}
                onClick={() => setFeedCategory(chip.id)}
                className={`cuts-filter-chip inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-bold transition-colors ${
                  feedCategory === chip.id ? "cuts-filter-chip--active" : ""
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
        <div className="cuts-feed__header-actions">
          <span className="cuts-feed__shortcut-hint hidden rounded-full px-2.5 py-1 text-xs font-medium md:inline-block">
            {t("↑/↓ 클립 이동 · M 음소거 토글", "↑/↓ move · M toggle mute")}
          </span>
          <Link href="/showcase/promo" className="cuts-feed__rewards inline-flex min-h-11 items-center whitespace-nowrap">
            {t("예고편 스튜디오", "Promo studio")}
          </Link>
          <Link href="/cuts/rewards" className="cuts-feed__rewards inline-flex min-h-11 items-center whitespace-nowrap">
            <Coins size={15} aria-hidden="true" />
            {t("리워드", "Rewards")}
          </Link>
          <Link href="/cuts/studio" className="cuts-feed__make inline-flex min-h-11 items-center whitespace-nowrap">
            <Clapperboard size={16} aria-hidden="true" />
            {t("클립 만들기", "Create clip")}
          </Link>
        </div>
      </header>
      <div className="cuts-feed__toolbar-strip">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-1.5">
          <SiteContextualSubNav pathnameOverride="/cuts" />
          <div className="flex flex-wrap items-center gap-2">
            <details className="cuts-aux-disclosure group/cuts-vote rounded-xl text-xs">
              <summary className="cuts-aux-summary flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                <span>{t("연출 제안 참여", "Suggest next cut")}</span>
                <ChevronDown size={15} aria-hidden="true" className="shrink-0 opacity-70 transition-transform duration-150 group-open/cuts-vote:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="cuts-aux-popover px-3 pb-3 pt-1">
                <CutsFandomCoCreationBar />
              </div>
            </details>
            <details className="cuts-aux-disclosure group/cuts-aux rounded-xl text-xs">
              <summary className="cuts-aux-summary flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                <span>{t("재생·음성 보조 옵션", "Playback & voice options")}</span>
                <ChevronDown size={15} aria-hidden="true" className="shrink-0 opacity-70 transition-transform duration-150 group-open/cuts-aux:rotate-180 motion-reduce:transition-none" />
              </summary>
              <section
                data-testid="cuts-rea-interactive-motion-dub-bar"
                aria-label={t("재생·음성 보조 옵션 설정", "Playback & voice options configuration")}
                className="cuts-aux-section break-keep [overflow-wrap:break-word] px-3.5 py-3"
              >
                <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
                  <div
                    className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0"
                    role="group"
                    aria-label={t("모션 방식 선택", "Motion mode selection")}
                  >
                    <span className="shrink-0 whitespace-nowrap pr-1 font-semibold opacity-75">{t("모션", "Motion")}</span>
                    {([
                      { id: "rive-statemachine", ko: "인터랙티브 모션", en: "Interactive motion" },
                      { id: "kling-pikaframes", ko: "카메라 움직임", en: "Camera motion" },
                      { id: "tooncrafter-cacani", ko: "중간 프레임 보간", en: "Frame interpolation" },
                    ] as const).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`cuts-rea-motion-${item.id}`}
                        aria-pressed={motionEngine === item.id}
                        onClick={() => setMotionEngine(item.id)}
                        className={`cuts-aux-btn inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors duration-150 ${
                          motionEngine === item.id ? "cuts-aux-btn--active" : ""
                        }`}
                      >
                        {t(item.ko, item.en)}
                      </button>
                    ))}
                  </div>
                  <div
                    className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0"
                    role="group"
                    aria-label={t("음성·음향 보조 선택", "Voice & audio options")}
                  >
                    <span className="shrink-0 whitespace-nowrap pr-1 font-semibold opacity-75">{t("음성·음향", "Audio")}</span>
                    {([
                      { id: "rask-heygen-130lang", ko: "다국어 더빙", en: "Multilingual dubbing" },
                      { id: "audio2face-rhubarb", ko: "입모양 맞춤", en: "Lip-sync match" },
                      { id: "lufs14-ducking", ko: "배경음 자동 조절", en: "Auto background volume" },
                    ] as const).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`cuts-rea-dub-${item.id}`}
                        aria-pressed={dubbingMode === item.id}
                        onClick={() => setDubbingMode(item.id)}
                        className={`cuts-aux-btn inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors duration-150 ${
                          dubbingMode === item.id ? "cuts-aux-btn--active" : ""
                        }`}
                      >
                        {t(item.ko, item.en)}
                      </button>
                    ))}
                  </div>
                </div>
                <p data-testid="cuts-rea-active-engine-summary" className="mt-2 text-xs leading-relaxed opacity-80">
                  {t(
                    `선택한 보조 설정: ${motionEngine === "rive-statemachine" ? "인터랙티브 모션" : motionEngine === "kling-pikaframes" ? "카메라 움직임" : "중간 프레임 보간"} · ${dubbingMode === "rask-heygen-130lang" ? "다국어 더빙" : dubbingMode === "audio2face-rhubarb" ? "입모양 맞춤" : "배경음 자동 조절"}`,
                    `Selected options: ${motionEngine === "rive-statemachine" ? "Interactive motion" : motionEngine === "kling-pikaframes" ? "Camera motion" : "Frame interpolation"} · ${dubbingMode === "rask-heygen-130lang" ? "Multilingual dubbing" : dubbingMode === "audio2face-rhubarb" ? "Lip-sync match" : "Auto background volume"}`,
                  )}
                </p>
                <SurfaceTelemetryAudioHud
                  testId="cuts-feed-telemetry-hud"
                  audioButtonTestId="cuts-feed-audio-btn"
                  locale={t("ko", "en") === "en" ? "en" : "ko"}
                  className="mt-3"
                  title={t("컷츠 피드 클립 구성", "Cuts feed clip split")}
                  summaryBadge={t(`${visibleClips.length}편 표시`, `${visibleClips.length} clips`)}
                  segments={[
                    { id: "reward", label: t("리워드 적격", "Reward ready"), value: visibleClips.filter((c) => isRewardEligibleClip(c)).length, tone: "good" },
                    { id: "remix", label: t("리믹스 허용", "Remix open"), value: visibleClips.filter((c) => isClipRemixAllowed(c, DEMO_EPISODES, remixPolicyOverrides)).length, tone: "accent" },
                    { id: "total", label: t("전체 보관", "Stored total"), value: clips.length, tone: "cool" },
                  ]}
                />
              </section>
            </details>
          </div>
        </div>
      </div>
      <div className="cuts-feed" ref={containerRef} aria-label={t("컷츠 피드", "Cuts feed")}>
      {fanOf ? (
        <div className="cuts-feed__filter" role="status">
          <p>
            {fanOfWork
              ? t("「{{title}}」 팬 리믹스", "Fan remixes of “{{title}}”")
                  .replace("{{title}}", fanOfWork.title)
              : t("팬 리믹스", "Fan remixes")}
          </p>
          <Link href="/cuts" className="cuts-feed__filter-clear">
            {t("전체 피드 보기", "View full feed")}
          </Link>
        </div>
      ) : null}
      {feedFailed && !feedReady ? (
        <div className="cuts-feed__empty">
          <ErrorState
            title={t("클립을 준비하지 못했어요", "Couldn't prepare the clips")}
            message={t(
              "피드를 여는 중 문제가 생겼어요. 다시 시도해 주세요.",
              "Something went wrong while opening the feed. Please try again.",
            )}
            onRetry={() => setSeedAttempt((value) => value + 1)}
          />
        </div>
      ) : !feedReady ? (
        <div className="cuts-feed__empty">
          <LoadingState variant="pulse" label={t("클립을 불러오는 중", "Loading clips")} />
          <p>{t("클립을 불러오는 중…", "Loading clips…")}</p>
        </div>
      ) : clips.length === 0 ? (
        <div className="cuts-feed__empty">
          <ActionableEmptyState
            icon={Clapperboard}
            art="none"
            title={t("아직 공개된 클립이 없어요.", "No published clips yet.")}
            description={t(
              "작품의 한 장면을 짧은 클립으로 만들어 첫 컷츠를 올려 보세요.",
              "Turn a moment from a title into a short clip and post the first Cuts.",
            )}
            primary={{
              href: "/cuts/studio",
              label: t("첫 클립 만들기", "Create the first clip"),
            }}
          />
        </div>
      ) : visibleClips.length === 0 ? (
        <div className="cuts-feed__empty">
          {fanOf ? (
            <ActionableEmptyState
              icon={Shuffle}
              art="none"
              title={t("아직 이 작품의 팬 리믹스가 없어요.", "No fan remixes of this title yet.")}
              description={t(
                "원작의 장면을 골라 나만의 순서로 다시 편집한 리믹스를 만들 수 있어요.",
                "Pick scenes from the original and re-edit them into your own remix.",
              )}
              primary={
                fanOfEpisode && resolveRemixAllowed(fanOfEpisode, remixPolicyOverrides)
                  ? {
                      href: `/cuts/studio?remixOf=${fanOfEpisode.titleId}:${fanOfEpisode.episodeNumber}`,
                      label: t("첫 리믹스 만들기", "Create the first remix"),
                    }
                  : {
                      href: "/cuts",
                      label: t("전체 피드 보기", "View full feed"),
                    }
              }
            />
          ) : (
            <ActionableEmptyState
              icon={Clapperboard}
              art="none"
              title={t("선택한 필터에 맞는 클립이 없어요.", "No clips match this filter yet.")}
              description={t(
                "전체 필터로 돌아가거나 직접 새 컷츠 클립을 만들어 보세요.",
                "Reset to all clips or create a new Cuts clip.",
              )}
              primary={{
                href: "/cuts/studio",
                label: t("새 클립 만들기", "Create a clip"),
              }}
            >
              <button
                type="button"
                data-testid="cuts-empty-reset-filter"
                onClick={() => setFeedCategory("all")}
                className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg hover:border-accent hover:text-accent"
              >
                {t("전체 클립 보기", "Show all clips")}
              </button>
            </ActionableEmptyState>
          )}
        </div>
      ) : (
        visibleClips.map((clip) => (
          <CutsFeedItem
            key={clip.id}
            clip={clip}
            active={clip.id === activeId}
            muted={muted}
            onToggleMute={toggleMute}
            motionEngine={motionEngine}
            dubbingMode={dubbingMode}
            remixAllowed={isClipRemixAllowed(clip, DEMO_EPISODES, remixPolicyOverrides)}
            fanRemixCount={countFanRemixes(clips, clip.titleId)}
            registerItemRef={(clipId, element) => {
              if (element) itemRefs.current.set(clipId, element);
              else itemRefs.current.delete(clipId);
            }}
          />
        ))
      )}
      </div>
    </div>
  );
}
