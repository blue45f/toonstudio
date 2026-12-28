import "./discover-cover-reel.css";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { AdultOverlay } from "@/shared/components/adult-overlay";
import { CoverImage } from "@/shared/components/cover-image";
import { SceneCoverArt } from "@/shared/components/scene-cover-art";
import { genreEn } from "@/shared/lib/catalog-names-en";
import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { Title } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";
import { armTitleCoverTransition, canUseSafeCoverViewTransition } from "@/shared/navigation/title-cover-transition-name";

import type { DiscoverHomeSnapshot } from "./discover-home";
import { pickDiscoverReel } from "./discover-reel-pick";

const SKELETON_CARD_KEYS = [0, 1, 2] as const;

const THUMB_HAIRLINE_FRAME =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

// discover-cover-reel.css의 카드 안쪽 폭이다. wide 컨테이너의 양쪽 여백과 카드 테두리·안쪽 패딩을 빼고,
// 3열에서는 카드 사이 간격 1.125rem 두 개도 뺀다. 첫 요청부터 맞는 표지를 받도록 sizes에 반영한다.
const REEL_POSTER_SIZES = [
  "(min-width: 1280px) calc((min(100vw, 82.5rem) - 6.25rem) / 3 - 0.875rem)",
  "(min-width: 48rem) calc((100vw - 5.25rem) / 3 - 0.875rem)",
  "calc(min((100vw - 2rem) * 0.84, 19rem) - 0.875rem)",
].join(", ");

function buildCaptionMeta(title: Title, bt: (ko: string, en: string) => string): string {
  const primaryGenre = title.genres?.[0]?.trim();
  const genreLabel = primaryGenre ? bt(primaryGenre, genreEn(primaryGenre)) : "";
  const rating = title.stats?.ratingAvg;
  const ratingLabel = typeof rating === "number" && Number.isFinite(rating) && rating > 0
    ? `${bt("평점", "Rated")} ${rating.toFixed(1)}`
    : "";
  const authorLabel = title.author?.trim() ?? "";
  return [genreLabel, ratingLabel || authorLabel].filter(Boolean).join(" · ");
}

/** 하단 캡션이 제목·장르·평점을 맡으므로 표지 영역은 배지·오버레이 글자 없이 순수 아트워크만 표시한다. */
function ReelCoverArtwork({ title, priority }: { readonly title: Title; readonly priority: boolean }) {
  const hasRenderableCover = isRenderableCoverUrl(title.coverImage);
  const pureArtFallback = (
    <div
      data-cover-fallback="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden="true"
    >
      <SceneCoverArt seed={title.id || title.slug || title.title} />
    </div>
  );

  return (
    <div
      className="relative size-full overflow-hidden bg-card"
      style={{
        background: buildSafeCoverBackground({ cover: title.cover, genres: title.genres, angleDeg: 145 }),
      }}
    >
      {hasRenderableCover && title.coverImage ? (
        <CoverImage
          src={title.coverImage}
          alt=""
          fallback={pureArtFallback}
          priority={priority}
          sizes={REEL_POSTER_SIZES}
          srcSet={coverStandardSrcSet(title.coverImage)}
          className="absolute inset-0 size-full object-cover contrast-[1.03] saturate-[1.04]"
        />
      ) : (
        pureArtFallback
      )}
      {title.ageRating === "19" ? (
        <AdultOverlay compact={false} hasCover={hasRenderableCover} />
      ) : null}
    </div>
  );
}

function ReelSlide({ title, index, onStep }: {
  readonly title: Title;
  readonly index: number;
  readonly onStep: (from: number, delta: -1 | 1) => void;
}) {
  const bt = useBilingual("DiscoverCoverReel");
  const posterRef = useRef<HTMLDivElement>(null);
  const metaId = useId();
  const captionMeta = buildCaptionMeta(title, bt);
  // 표지에 초점이 있을 때 좌우 화살표로 넘긴다.
  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    onStep(index, event.key === "ArrowRight" ? 1 : -1);
  };
  return (
    <li
      className="discover-reel__slide motion-reduce:transform-none motion-reduce:transition-none"
      data-reel-index={index}
      data-discover-featured-card="true"
    >
      <div
        ref={posterRef}
        className={`discover-reel__poster rounded-[0.625rem] ${THUMB_HAIRLINE_FRAME}`}
      >
        <ReelCoverArtwork title={title} priority={index === 0} />
      </div>
      <div className="discover-reel__caption">
        <span aria-hidden="true" className="discover-reel__title [word-break:keep-all]">{title.title}</span>
        {captionMeta ? (
          <span id={metaId} className="discover-reel__meta tabular-nums [word-break:keep-all]">{captionMeta}</span>
        ) : null}
      </div>
      {/* 카드 전체를 덮는 sibling 링크: TitleCard의 StretchedTitleLink 규약과 같아 배지·작가명과 label-content-name-mismatch 및 nested-interactive 충돌을 피한다. */}
      <Link
        onKeyDown={onKeyDown}
        href={`/title/${title.slug}`}
        viewTransition={canUseSafeCoverViewTransition()}
        data-route-return-focus={`catalog-title:${title.id}`}
        onClick={() => armTitleCoverTransition(posterRef.current, title.slug)}
        className="discover-reel__link motion-reduce:transition-none"
        aria-label={title.title}
        aria-describedby={captionMeta ? metaId : undefined}
      />
    </li>
  );
}

export interface DiscoverCoverReelProps {
  readonly snapshot: DiscoverHomeSnapshot | null;
  readonly loading: boolean;
}

/**
 * 첫 화면 대표 작품 카드(최대 3장) — 썸네일 우선 구성과 한 줄 캡션으로 바로 고른다.
 * 작품이 없으면 가짜 표지를 만들지 않고 자리를 비운다. 그림은 쪽 머리의 장면이 맡는다.
 */
export function DiscoverCoverReel({ snapshot, loading }: DiscoverCoverReelProps) {
  const bt = useBilingual("DiscoverCoverReel");
  const titles = useMemo(() => pickDiscoverReel(snapshot), [snapshot]);
  const trackRef = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    // 왼쪽 끝에 가장 가까운 표지가 지금 보는 작품이다.
    const measure = () => {
      frame = 0;
      const slides = [...track.querySelectorAll<HTMLElement>("[data-reel-index]")];
      const left = track.scrollLeft;
      let nearest = 0;
      let best = Number.POSITIVE_INFINITY;
      slides.forEach((slide, index) => {
        const distance = Math.abs(slide.offsetLeft - left);
        if (distance < best) { best = distance; nearest = index; }
      });
      setActive(nearest);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => { track.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [titles]);

  const go = useCallback((index: number) => {
    const track = trackRef.current;
    const slide = track?.querySelector<HTMLElement>(`[data-reel-index="${index}"]`);
    if (!track || !slide) return;
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({ left: slide.offsetLeft, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const step = useCallback((from: number, delta: -1 | 1) => {
    const next = Math.min(titles.length - 1, Math.max(0, from + delta));
    if (next === from) return;
    go(next);
    trackRef.current?.querySelector<HTMLElement>(`[data-reel-index="${next}"] a`)?.focus({ preventScroll: true });
  }, [go, titles.length]);

  if (loading && titles.length === 0) {
    return (
      <div className="discover-reel" data-state="loading" role="status" aria-busy="true"
        aria-label={bt("작품을 불러오는 중", "Loading stories")}>
        <div className="discover-reel__skeleton-grid" aria-hidden="true">
          {SKELETON_CARD_KEYS.map((key) => (
            <div key={key} className="discover-reel__ghost-card">
              <span className="discover-reel__ghost skeleton" />
              <span className="discover-reel__ghost-line skeleton" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (titles.length === 0) return null;

  return (
    <section
      className="discover-reel"
      aria-roledescription={bt("넘겨 보기", "carousel")}
      aria-label={bt("오늘의 작품", "Today's stories")}
      data-testid="discover-cover-reel"
      data-featured-card-count={titles.length}
    >
      <ol ref={trackRef} className="discover-reel__track">
        {titles.map((title, index) => <ReelSlide key={title.id} title={title} index={index} onStep={step} />)}
      </ol>
      {titles.length > 1 ? (
        <div className="discover-reel__nav">
          <button
            type="button"
            className="discover-reel__step min-h-11 min-w-11 motion-reduce:transform-none motion-reduce:transition-none"
            onClick={() => go(Math.max(0, active - 1))}
            disabled={active === 0}
            aria-label={bt("이전 작품", "Previous story")}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="discover-reel__dots" aria-hidden="true">
            {titles.map((title, index) => <span key={title.id} data-on={index === active} />)}
          </span>
          <span className="sr-only" aria-live="polite">{`${active + 1} / ${titles.length}`}</span>
          <button
            type="button"
            className="discover-reel__step min-h-11 min-w-11 motion-reduce:transform-none motion-reduce:transition-none"
            onClick={() => go(Math.min(titles.length - 1, active + 1))}
            disabled={active === titles.length - 1}
            aria-label={bt("다음 작품", "Next story")}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </section>
  );
}
