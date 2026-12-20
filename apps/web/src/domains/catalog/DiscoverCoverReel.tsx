import "./discover-cover-reel.css";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { TitlePoster } from "@/shared/components/title-poster";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { Title } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";
import { armTitleCoverTransition, canUseSafeCoverViewTransition } from "@/shared/navigation/title-cover-transition-name";

import type { DiscoverHomeSnapshot } from "./discover-home";
import { pickDiscoverReel } from "./discover-reel-pick";

function ReelSlide({ title, index, onStep }: {
  readonly title: Title;
  readonly index: number;
  readonly onStep: (from: number, delta: -1 | 1) => void;
}) {
  const posterRef = useRef<HTMLDivElement>(null);
  // 표지에 초점이 있을 때 좌우 화살표로 넘긴다.
  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    onStep(index, event.key === "ArrowRight" ? 1 : -1);
  };
  return (
    <li className="discover-reel__slide" data-reel-index={index}>
      <div ref={posterRef} className="discover-reel__poster">
        <TitlePoster
          title={title}
          size="hero"
          priority={index === 0}
          sizes="(max-width: 767px) calc(100vw - 2rem), min(calc((100svh - 13.5rem) * 0.75), 34.5rem)"
          titleAs="div"
          unframed
        />
      </div>
      {/* 카드 전체를 덮는 sibling 링크: TitleCard의 StretchedTitleLink 규약과 같아 배지·작가명과 label-content-name-mismatch 및 nested-interactive 충돌을 피한다. */}
      <Link
        onKeyDown={onKeyDown}
        href={`/title/${title.slug}`}
        viewTransition={canUseSafeCoverViewTransition()}
        data-route-return-focus={`catalog-title:${title.id}`}
        onClick={() => armTitleCoverTransition(posterRef.current, title.slug)}
        className="discover-reel__link"
        aria-label={title.title}
      />
    </li>
  );
}

export interface DiscoverCoverReelProps {
  readonly snapshot: DiscoverHomeSnapshot | null;
  readonly loading: boolean;
}

/**
 * 오늘의 작품 표지가 화면을 채우고, 옆으로 밀면 다음 작품이 온다.
 * 작품이 없으면 가짜 표지를 만들지 않고 장면 한 장을 둔다.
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
        <span className="discover-reel__ghost skeleton" aria-hidden="true" />
      </div>
    );
  }

  if (titles.length === 0) {
    return (
      <div className="discover-reel" data-state="empty">
        <ScenePanel scene="gallery" ratio="wide" priority className="discover-reel__scene" />
      </div>
    );
  }

  return (
    <section className="discover-reel" aria-roledescription={bt("넘겨 보기", "carousel")}
      aria-label={bt("오늘의 작품", "Today's stories")} data-testid="discover-cover-reel">
      <ol ref={trackRef} className="discover-reel__track">
        {titles.map((title, index) => <ReelSlide key={title.id} title={title} index={index} onStep={step} />)}
      </ol>
      {titles.length > 1 ? (
        <div className="discover-reel__nav">
          <button type="button" className="discover-reel__step" onClick={() => go(Math.max(0, active - 1))}
            disabled={active === 0} aria-label={bt("이전 작품", "Previous story")}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="discover-reel__dots" aria-hidden="true">
            {titles.map((title, index) => <span key={title.id} data-on={index === active} />)}
          </span>
          <span className="sr-only" aria-live="polite">{`${active + 1} / ${titles.length}`}</span>
          <button type="button" className="discover-reel__step" onClick={() => go(Math.min(titles.length - 1, active + 1))}
            disabled={active === titles.length - 1} aria-label={bt("다음 작품", "Next story")}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </section>
  );
}
