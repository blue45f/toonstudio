import { ArrowLeftRight, Film, Link2, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
import {
  ATELIER_HORIZON_PAGE_HEROES_24,
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

import { SceneEmpty } from "./public/SceneEmpty";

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
  const [videoBriefOpen, setVideoBriefOpen] = useState(false);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);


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
    let totalSteps = 0;
    let totalDurationSec = 0;
    for (const clip of shown) {
      const legacy = clip as { readonly strokeCount?: number; readonly durationMs?: number };
      totalSteps += clip.stepCount ?? legacy.strokeCount ?? 0;
      totalDurationSec +=
        clip.durationSec ?? (typeof legacy.durationMs === "number" ? legacy.durationMs / 1000 : 0);
    }
    return {
      totalSteps,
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
      toast(b("갤러리 주소 복사됨", "Gallery link copied"), { tone: "success" });
    } catch {
      toast(b("복사하지 못했어요. 주소를 직접 복사해 주세요.", "Could not copy. Copy the URL manually."), { tone: "error" });
    }
  }

  return (
    <Container>
      <SceneHead scene="lapse" size="strip" title={b("타임랩스", "Timelapse")}
        corner={<SiteContextualSubNav pathnameOverride="/community/timelapse" />}
        action={{ label: b("만들기", "Make one"), icon: Plus, to: "/studio" }}
        moreLabel={b("더보기", "More")}
        more={[{ label: b("갤러리 주소 복사", "Copy gallery link"), icon: Link2, onSelect: () => void copyGalleryLink() }]} />
      <PageExtra><p className="m-0">{b(
        "로그인 없이 창작자의 실제 드로잉 과정을 짧은 영상으로 감상하세요.",
        "Watch creators' live drawing processes without signing in.",
      )}</p></PageExtra>
      {clips.length > 0 || mineOnly || query ? (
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
            className="inline-flex min-h-11 min-w-0 flex-1 basis-40 items-center sm:max-w-72"
          >
            <span className="sr-only">{b("클립 검색", "Search clips")}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => updateSearchQuery(e.target.value)}
              placeholder={b("검색", "Search")}
              style={{ minHeight: "44px" }}
              className="min-h-11 scroll-my-24 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </label>
        </div>
      ) : null}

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
              "영상은 편집한 순서를 빠르게 이어 보여 줘요. 누가 어떤 도구로 그렸는지는 확인하지 않아요.",
              "Clips replay a page's edit steps at high speed. They don't confirm who drew the work or which tools were used.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      <section aria-labelledby="timelapse-results-title" className="mt-5">
        <div className={shown.length > 0 ? "flex flex-wrap items-baseline gap-2.5" : "sr-only"}>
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
                  `편집 ${aggregateStats.totalSteps.toLocaleString("ko-KR")}단계 · ${aggregateStats.totalSeconds}초`,
                  `${aggregateStats.totalSteps.toLocaleString("en-US")} edit steps · ${aggregateStats.totalSeconds}s`,
                )}
              </span>
            ) : null}
        </div>

        {!hydrated && clips.length === 0 ? (
          <p role="status" className="mt-6 text-sm text-fg-2">
            {b("클립을 불러오는 중이에요…", "Loading clips…")}
          </p>
        ) : shown.length === 0 ? (
          query.trim() ? (
            <SceneEmpty scene="seek" text={b("검색어와 일치하는 클립이 없어요", "No clips match your search")}
              action={{ label: b("검색어 지우기", "Clear search"), onSelect: () => updateSearchQuery("") }} />
          ) : (
            <SceneEmpty scene="cinema" text={mineOnly
              ? b("아직 내 클립이 없어요", "No clips of yours yet")
              : b("아직 공유된 클립이 없어요", "No shared clips yet")} />
          )
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4" data-ink-stagger="panel">
            {shown.map((clip) => (
              <TimelapseClipCard key={clip.id} clip={clip} />
            ))}
          </div>
        )}
      </section>
    </Container>
  );
}
