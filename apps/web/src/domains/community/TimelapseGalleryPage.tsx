import { ArrowLeftRight, Check, Clapperboard, Film, Link2, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import {
  TIMELAPSE_CLIP_SORT_OPTIONS,
  TimelapseClipCard,
  parseTimelapseClipSort,
  sortTimelapseClips,
  useTimelapseShareHydrated,
  useTimelapseShareStore,
  visibleTimelapseClips,
} from "@/domains/creator/public/timelapse";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useGuestSession } from "@/domains/auth/public/session/guest-session";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import {
  ATELIER_HORIZON_PAGE_HEROES_24,
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-horizon-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { TimelapseTelemetryAudioPreview } from "./TimelapseTelemetryAudioPreview";

const SCOPE = "domains.community.TimelapseGalleryPage";
const TIMELAPSE_HERO = ATELIER_HORIZON_PAGE_HEROES_24["timelapse-gallery"];
const TIMELAPSE_VIDEO_OVERVIEW = NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4[0];
const TIMELAPSE_CAPTIONS_SRC =
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[0]?.captionsSrc ??
  "/audio/notebooklm-guides/guide-reader-tags-chat.vtt";

export function TimelapseGalleryPage() {
  const b = useBilingual(SCOPE);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const sort = parseTimelapseClipSort(searchParams.get("sort"));
  const mineOnly = searchParams.get("mine") === "1";
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(() => urlQuery);
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [telemetryMode, setTelemetryMode] = useState<"stroke-heatmap" | "layer-chronology" | "c2pa-human-proof">("stroke-heatmap");
  const [replaySpeed, setReplaySpeed] = useState<"1x" | "4x" | "16x">("4x");
  const [videoBriefOpen, setVideoBriefOpen] = useState(false);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const clips = useTimelapseShareStore((s) => s.clips);
  const hydrated = useTimelapseShareHydrated();
  const { status, data } = useSession();
  const { guest } = useGuestSession();

  const ownerIds = useMemo(() => {
    const ids: string[] = [];
    if (status === "authenticated" && data?.user?.id) ids.push(`user:${data.user.id}`);
    if (guest) ids.push(`guest:${guest.id}`);
    return ids;
  }, [status, data, guest]);

  const shown = useMemo(() => {
    const visible = visibleTimelapseClips(clips, { ownerIds });
    const pool = mineOnly ? visible.filter((clip) => ownerIds.includes(clip.ownerKey)) : visible;
    const q = query.trim().toLowerCase();
    const filtered = q
      ? pool.filter(
          (clip) =>
            clip.title.toLowerCase().includes(q) ||
            clip.description.toLowerCase().includes(q) ||
            clip.authorName.toLowerCase().includes(q),
        )
      : pool;
    return sortTimelapseClips(filtered, sort);
  }, [clips, ownerIds, mineOnly, query, sort]);

  const aggregateStats = useMemo(() => {
    let totalStrokes = 0;
    let totalDurationSec = 0;
    for (const clip of shown) {
      const legacy = clip as { readonly strokeCount?: number; readonly durationMs?: number };
      totalStrokes += clip.stepCount ?? legacy.strokeCount ?? 0;
      totalDurationSec +=
        clip.durationSec ?? (typeof legacy.durationMs === "number" ? legacy.durationMs / 1000 : 0);
    }
    return {
      totalStrokes,
      totalSeconds: Math.max(0, Math.round(totalDurationSec)),
    };
  }, [shown]);

  function updateParam(key: "sort" | "mine" | "q", value: string | null) {
    const next = new URLSearchParams(searchParams);
    if (value === null || value === "") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  }

  function updateSearchQuery(nextVal: string) {
    setQuery(nextVal);
    updateParam("q", nextVal.trim() ? nextVal : null);
  }

  async function copyGalleryLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleChipKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }
    const group = event.currentTarget.parentElement;
    if (!group) return;
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(event.currentTarget);
    if (currentIndex === -1) return;
    event.preventDefault();
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = buttons.length - 1;
    }
    buttons[nextIndex]?.focus();
  }

  return (
    <Container>
      <SiteContextualSubNav pathnameOverride="/community/timelapse" className="mb-5" />
      <SitePageHeader
        surface="plain"
        eyebrow={b("타임랩스", "Timelapse")}
        icon={Clapperboard}
        title={b("타임랩스 갤러리", "Timelapse gallery")}
        description={b(
          "로그인 없이 창작자의 실제 드로잉 과정을 짧은 영상으로 감상하세요.",
          "Watch creators' live drawing processes without signing in.",
        )}
        actions={
          <Link
            href="/studio"
            style={{ minHeight: "44px" }}
            className="inline-flex min-h-11 scroll-my-24 items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Plus size={14} aria-hidden />
            {b("내 타임랩스 만들기", "Make my timelapse")}
          </Link>
        }
      >
        <div
          className="mt-4 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={b("타임랩스 목록 필터 및 검색", "Timelapse list filters and search")}
          data-testid="timelapse-filter-controls"
        >
          <label
            style={{ minHeight: "44px" }}
            className="inline-flex min-h-11 scroll-my-24 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1 text-xs text-fg-2 focus-within:border-accent focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
          >
            <ArrowLeftRight size={13} aria-hidden />
            <span className="sr-only">{b("정렬", "Sort")}</span>
            <select
              value={sort}
              onChange={(e) => updateParam("sort", e.target.value)}
              className="min-h-11 bg-transparent text-fg outline-none"
            >
              {TIMELAPSE_CLIP_SORT_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {b(option.ko, option.en)}
                </option>
              ))}
            </select>
          </label>
          <label
            data-testid="timelapse-filter-mine-chip"
            data-state={mineOnly ? "active" : "inactive"}
            style={{ minHeight: "44px" }}
            className={`inline-flex min-h-11 scroll-my-24 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium leading-snug break-words [overflow-wrap:anywhere] transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${
              mineOnly
                ? "border-accent/55 bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:border-accent/50"
            }`}
          >
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => updateParam("mine", e.target.checked ? "1" : null)}
              className="size-4 shrink-0 accent-[var(--color-accent)] focus-visible:outline-none"
            />
            <span className="break-words [overflow-wrap:anywhere]">{b("내 클립만", "My clips only")}</span>
          </label>
          <label
            style={{ minHeight: "44px" }}
            className="inline-flex min-h-11 min-w-0 flex-1 basis-full items-center sm:max-w-72 sm:basis-60"
          >
            <span className="sr-only">{b("클립 검색", "Search clips")}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => updateSearchQuery(e.target.value)}
              placeholder={b("제목·설명·작성자로 검색", "Search title, description, author")}
              style={{ minHeight: "44px" }}
              className="min-h-11 scroll-my-24 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </label>
        </div>
      </SitePageHeader>

      <div className="mt-5">
        <AtelierPageVisualHero
          testId="timelapse-atelier-visual-hero"
          imageSrc={TIMELAPSE_HERO.src}
          imageAlt={b(TIMELAPSE_HERO.altKo, TIMELAPSE_HERO.altEn)}
          eyebrow={b(TIMELAPSE_HERO.eyebrowKo, TIMELAPSE_HERO.eyebrowEn)}
          title={b(TIMELAPSE_HERO.titleKo, TIMELAPSE_HERO.titleEn)}
          subtitle={b(TIMELAPSE_HERO.subtitleKo, TIMELAPSE_HERO.subtitleEn)}
          chips={TIMELAPSE_HERO.chips.map((chip) => ({
            label: b(chip.labelKo, chip.labelEn),
            value: b(chip.valueKo, chip.valueEn),
          }))}
          actions={
            TIMELAPSE_VIDEO_OVERVIEW ? (
              <div className="flex w-full flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="timelapse-video-brief-toggle"
                    aria-pressed={videoBriefOpen}
                    onClick={() => setVideoBriefOpen((prev) => !prev)}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      videoBriefOpen
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    <Film size={14} aria-hidden="true" />
                    <span>
                      {videoBriefOpen
                        ? b("동영상 브리핑 닫기", "Close video brief")
                        : b(
                            `동영상 브리핑 보기 (${TIMELAPSE_VIDEO_OVERVIEW.durationLabel})`,
                            `Watch video brief (${TIMELAPSE_VIDEO_OVERVIEW.durationLabel})`,
                          )}
                    </span>
                  </button>
                </div>
                {videoBriefOpen ? (
                  <div
                    data-testid="timelapse-video-brief-player"
                    className="rounded-xl border border-line bg-panel p-2.5 [word-break:keep-all]"
                  >
                    <p className="mb-1.5 text-xs font-semibold text-fg">
                      {b(TIMELAPSE_VIDEO_OVERVIEW.titleKo, TIMELAPSE_VIDEO_OVERVIEW.titleEn)}
                    </p>
                    <video
                      controls
                      preload="none"
                      playsInline
                      poster={TIMELAPSE_VIDEO_OVERVIEW.posterSrc}
                      src={TIMELAPSE_VIDEO_OVERVIEW.videoSrc}
                      aria-label={b(
                        TIMELAPSE_VIDEO_OVERVIEW.titleKo,
                        TIMELAPSE_VIDEO_OVERVIEW.titleEn,
                      )}
                      className="aspect-video w-full max-w-lg rounded-lg border border-line bg-card"
                    >
                      <track
                        kind="captions"
                        src={TIMELAPSE_CAPTIONS_SRC}
                        srcLang="ko"
                        label={b("한국어 자막", "Korean captions")}
                        default
                      />
                    </video>
                  </div>
                ) : null}
              </div>
            ) : undefined
          }
          disclosureLabel={b(TIMELAPSE_HERO.disclosureLabelKo, TIMELAPSE_HERO.disclosureLabelEn)}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {b(
              "공개된 클립은 정렬·검색·내 클립만 필터로 좁힐 수 있고, 현재 조건 주소를 그대로 복사해 공유할 수 있어요.",
              "Filter public clips by sort, search query, or your own uploads, and copy the current URL to share your view.",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {b(
              "하단 영상 분석 도구에서 필압 밀도, 5단계 공정 타임라인, 직접 작화 서명(C2PA) 모드를 비교해 볼 수 있어요.",
              "Expand the clip inspection tools below to compare stroke pressure density, 5-stage layer chronology, and C2PA human-drawn proof.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      <section aria-labelledby="timelapse-results-title" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 id="timelapse-results-title" className="text-lg font-semibold text-fg">
              {mineOnly ? b("내 클립", "My clips") : b("공유된 클립", "Shared clips")}
            </h2>
            <p className="text-sm text-fg-2" aria-live="polite">
              {b(`총 ${shown.length}개`, `${shown.length} total`)}
            </p>
            {shown.length > 0 ? (
              <span
                data-testid="timelapse-aggregate-stats"
                className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs tabular-nums text-fg-3"
              >
                {b(
                  `누적 ${aggregateStats.totalStrokes.toLocaleString("ko-KR")}획 · ${aggregateStats.totalSeconds}초`,
                  `${aggregateStats.totalStrokes.toLocaleString("en-US")} strokes · ${aggregateStats.totalSeconds}s`,
                )}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            data-testid="timelapse-copy-filter-link"
            onClick={() => void copyGalleryLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {copiedLink ? <Check size={14} aria-hidden className="text-good" /> : <Link2 size={14} aria-hidden />}
            {copiedLink ? b("갤러리 주소 복사됨", "Gallery link copied") : b("갤러리 주소 복사", "Copy gallery link")}
          </button>
        </div>

        {!hydrated && clips.length === 0 ? (
          <p role="status" className="mt-6 text-sm text-fg-2">
            {b("클립을 불러오는 중이에요…", "Loading clips…")}
          </p>
        ) : shown.length === 0 ? (
          query.trim() ? (
            <ActionableEmptyState
              icon={Clapperboard}
              title={b("검색어와 일치하는 클립이 없어요", "No clips match your search")}
              description={b("검색어를 지우면 전체 클립을 다시 볼 수 있어요.", "Clear the search to see all clips again.")}
              primary={(
                <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-sm font-bold text-on-accent" onClick={() => setQuery("")}>
                  {b("검색어 지우기", "Clear search")}
                </button>
              )}
              className="mt-6"
              art="search"
            />
          ) : (
            <ActionableEmptyState
              icon={Clapperboard}
              title={
                mineOnly
                  ? b("아직 내 클립이 없어요", "No clips of yours yet")
                  : b("아직 공유된 클립이 없어요", "No shared clips yet")
              }
              description={b(
                "스튜디오에서 타임랩스를 녹화하고 한 번의 클릭으로 공유해보세요.",
                "Record a timelapse in the studio and share it with a single click.",
              )}
              primary={{ href: "/studio", label: b("스튜디오로 가기", "Go to studio") }}
              className="mt-6"
              art="library"
            />
          )
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4" data-ink-stagger="panel">
            {shown.map((clip) => (
              <TimelapseClipCard key={clip.id} clip={clip} />
            ))}
          </div>
        )}
      </section>
      <SiteDisclosure title={b("영상 분석 도구", "Clip inspection tools")} className="mt-5">
      <section
        aria-label={b("타임랩스 필압 및 공정 검증 도구", "Timelapse stroke & layer inspection")}
        data-testid="timelapse-rea-telemetry-bar"
        className="mt-4 rounded-xl border border-line bg-panel/45 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 text-xs font-semibold leading-snug text-fg break-words [overflow-wrap:anywhere]">
            {b("필압 밀도 · 제작 공정 타임라인 · 창작 서명 확인", "Stroke density, layer chronology & human-stroke proof")}
          </span>
          <span
            data-testid="timelapse-rea-telemetry-status"
            className="min-w-0 rounded-lg bg-raised px-2.5 py-1 text-xs font-medium leading-snug tabular-nums text-fg-2 break-words [overflow-wrap:anywhere]"
          >
            {telemetryMode === "stroke-heatmap"
              ? b(
                  `현재 목록 누적 ${aggregateStats.totalStrokes.toLocaleString("ko-KR")}획 필압·속도 밀도 보기 (${replaySpeed} 재생)`,
                  `Pressure & stroke heatmap across ${aggregateStats.totalStrokes.toLocaleString("en-US")} strokes (${replaySpeed} replay)`,
                )
              : telemetryMode === "layer-chronology"
                ? b(`러프→선화→밑색→명암→조명 5단계 공정 (${replaySpeed} 재생)`, `Rough→Line→Flat→Shade→Light 5-stage sequence (${replaySpeed} replay)`)
                : b(`작가 직접 작화 서명(C2PA · 인공지능 생성 개입 0% · ${replaySpeed})`, `Human-drawn signature (C2PA · 0% AI generation · ${replaySpeed})`)}
          </span>
        </div>
        <div className="mt-2.5 rounded-xl border border-line/70 bg-card/75 px-3 py-2">
          {telemetryMode === "stroke-heatmap" ? (
            <svg viewBox="0 0 360 44" className="h-auto w-full text-accent" aria-hidden="true">
              {[0.2, 0.45, 0.75, 0.95, 0.6, 0.35, 0.85, 0.5, 0.25, 0.7, 0.9, 0.4].map((op, i) => (
                <rect
                  key={i}
                  x={8 + i * 29}
                  y={10}
                  width="22"
                  height="24"
                  rx="4"
                  fill="currentColor"
                  fillOpacity={op}
                />
              ))}
            </svg>
          ) : telemetryMode === "layer-chronology" ? (
            <svg viewBox="0 0 420 50" className="h-auto w-full text-fg-2" aria-hidden="true">
              {[
                b("러프", "Rough"),
                b("선화", "Line"),
                b("밑색", "Flat"),
                b("명암", "Shade"),
                b("조명", "Light"),
              ].map((step, i) => {
                const x = 10 + i * 82;
                return (
                  <g key={step} className={i === 4 ? "text-accent" : "text-fg-2"}>
                    <rect
                      x={x}
                      y={10}
                      width="66"
                      height="30"
                      rx="8"
                      fill="currentColor"
                      fillOpacity={0.1 + i * 0.04}
                      stroke="currentColor"
                      strokeOpacity="0.45"
                      strokeWidth="1.2"
                    />
                    <text x={x + 33} y="29" textAnchor="middle" fill="currentColor" fontSize="10.5" fontWeight="600">
                      {step}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <svg viewBox="0 0 360 44" className="h-auto w-full text-accent" aria-hidden="true">
              <path
                d="M22 10 L36 15 V24 C36 31 29 36 22 39 C15 36 8 31 8 24 V15 Z"
                fill="currentColor"
                fillOpacity="0.16"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path d="M16 24 L20 28 L29 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <path
                d="M54 27 Q 92 12 130 24 T 206 20 T 282 26 T 346 18"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.65"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="flex flex-wrap items-center gap-2"
            style={{ gap: "8px" }}
            role="group"
            aria-label={b("타임랩스 분석 모드", "Timelapse inspection mode")}
          >
            {([
              ["stroke-heatmap", b("필압·속도 스트로크 히트맵", "Pressure & Velocity Heatmap")],
              ["layer-chronology", b("5단계 제작 공정 타임라인", "5-Stage Layer Chronology")],
              ["c2pa-human-proof", b("직접 작화 서명(C2PA)", "Human-Drawn Proof (C2PA)")],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`timelapse-rea-mode-${id}`}
                data-state={telemetryMode === id ? "active" : "inactive"}
                aria-pressed={telemetryMode === id}
                onClick={() => setTelemetryMode(id)}
                onKeyDown={handleChipKeyDown}
                style={{ minHeight: "44px", minWidth: "44px" }}
                className={`inline-flex min-h-11 min-w-11 max-w-full scroll-my-24 items-center justify-center rounded-lg border px-3 py-2 text-left text-xs font-medium leading-snug break-words [overflow-wrap:anywhere] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  telemetryMode === id
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:border-accent/50"
                }`}
              >
                <span className="break-words [overflow-wrap:anywhere]">{label}</span>
              </button>
            ))}
          </div>
          <div
            className="flex flex-wrap items-center gap-2"
            style={{ gap: "8px" }}
            role="group"
            aria-label={b("리플레이 배속", "Replay speed")}
          >
            {(["1x", "4x", "16x"] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                data-testid={`timelapse-rea-speed-${spd}`}
                data-state={replaySpeed === spd ? "active" : "inactive"}
                aria-pressed={replaySpeed === spd}
                onClick={() => setReplaySpeed(spd)}
                onKeyDown={handleChipKeyDown}
                style={{ minHeight: "44px", minWidth: "44px" }}
                className={`inline-flex min-h-11 min-w-11 scroll-my-24 items-center justify-center rounded-lg border px-3 py-2 text-xs font-medium leading-snug tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  replaySpeed === spd
                    ? "border-accent/55 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-3 hover:border-accent/50"
                }`}
              >
                {spd}
              </button>
            ))}
          </div>
        </div>
        <TimelapseTelemetryAudioPreview
          replaySpeed={replaySpeed}
          totalStrokes={aggregateStats.totalStrokes}
          totalSeconds={aggregateStats.totalSeconds}
        />
      </section>

      </SiteDisclosure>
    </Container>
  );
}
