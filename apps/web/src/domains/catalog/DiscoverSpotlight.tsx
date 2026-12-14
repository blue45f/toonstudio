import "./discover-hub-layout.css";
import "./discover-mood-curator.css";
import "./catalog-reading-room.css";

import { ArrowRight, Star } from "lucide-react";
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import type { Title } from "@/shared/lib/types";

import { CoverImage } from "@/shared/components/cover-image";
import { EditorialCoverMotif } from "@/shared/components/editorial-cover-motif";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { genreColor, spectrumGradient } from "@/shared/lib/genre-color";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { pickDiscoverSpotlight, type DiscoverHomeSnapshot } from "./discover-home";

type SerialStatus = Title["status"];

const STATUS_LABEL: Record<SerialStatus, readonly [string, string]> = {
  ongoing: ["연재중", "Ongoing"],
  completed: ["완결", "Completed"],
  hiatus: ["휴재", "On hiatus"],
};

type SpotlightStory = Pick<Title, "id" | "slug" | "title" | "author" | "genres" | "coverImage" | "synopsis"> &
  Partial<Pick<Title, "stats" | "status">>;

/** 추천 목록이 도착할 때까지 첫 화면의 제목과 링크를 그대로 이어서 쓴다. */
function readOpeningStory(): SpotlightStory | null {
  if (typeof document === "undefined") return null;
  const pick = document.querySelector('#public-opening[data-surface="discover"] .opening-pick');
  const slug = /^\/title\/([\w-]+)$/u.exec(pick?.getAttribute("href") ?? "")?.[1];
  const title = pick?.querySelector("strong")?.textContent;
  if (!slug || !title) return null;
  return {
    id: slug, slug, title, author: pick?.querySelector(".opening-author")?.textContent ?? "",
    genres: [], synopsis: "",
  };
}

/** 표지를 불러오지 못했을 때 쓰는 아틀리에 북커버 카드 — 장르 배지, 에디토리얼 띠, 전체 제목과 일러스트 액센트. */
function PosterFallback({
  title,
  className,
  compact = false,
}: {
  readonly title: SpotlightStory;
  readonly className?: string;
  readonly compact?: boolean;
}) {
  const primaryGenre = (Array.isArray(title.genres) ? title.genres[0] : undefined) || "STUDIO";
  if (compact) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "relative flex size-full flex-col justify-between overflow-hidden bg-[linear-gradient(150deg,color-mix(in_oklch,var(--color-accent)_28%,var(--color-panel)),color-mix(in_oklch,var(--color-cool)_16%,var(--color-canvas)))] p-1 text-fg",
          className,
        )}
      >
        <EditorialCoverMotif genres={title.genres} className="absolute inset-0 size-full text-fg/15" />
        <span className="relative block h-1 w-full rounded-full bg-accent/65" />
        <span className="relative line-clamp-2 break-keep text-left font-display text-xs font-bold leading-tight text-fg">
          {title.title}
        </span>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex size-full flex-col justify-between overflow-hidden bg-[linear-gradient(148deg,color-mix(in_oklch,var(--color-accent)_30%,var(--color-panel)),color-mix(in_oklch,var(--color-cool)_18%,var(--color-canvas)))] p-5 text-fg sm:p-6",
        className,
      )}
    >
      <img
        src="/brand/illustrated-20260928/luna-640.webp"
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={(event) => { event.currentTarget.style.display = "none"; }}
        className="pointer-events-none absolute right-0 bottom-0 aspect-square h-full w-auto max-w-[75%] object-cover object-right opacity-28 mix-blend-luminosity"
      />
      <EditorialCoverMotif genres={title.genres} className="absolute inset-0 size-full text-fg/18" />
      <span className="relative flex items-center justify-between gap-2">
        <span className="hidden items-center rounded-full border border-accent/40 bg-panel/85 px-2.5 py-0.5 text-xs font-semibold text-accent md:inline-flex">
          {primaryGenre}
        </span>
        <svg viewBox="0 0 28 28" width="22" height="22" fill="none" className="ml-auto shrink-0 text-accent/80" aria-hidden="true" focusable="false">
          <rect x="4" y="3" width="20" height="22" rx="3" stroke="currentColor" strokeWidth="1.6" />
          <line x1="9" y1="3" x2="9" y2="25" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="16.5" cy="12" r="3" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </span>
      {" "}
      <span className="relative mt-auto ml-auto flex max-w-[14rem] flex-col gap-1.5 rounded-xl border border-line/75 bg-panel/82 p-3.5 text-left shadow-sm">
        <span className="block h-1 w-10 rounded-full bg-accent" />
        <span className="line-clamp-3 break-keep font-display text-base font-bold leading-snug text-fg sm:text-lg">
          {title.title}
        </span>
        {" "}
        {title.author ? (
          <span className="truncate text-xs font-medium text-fg-2">{title.author}</span>
        ) : null}
      </span>
    </span>
  );
}

function Poster({
  title,
  className,
  glyphClassName,
  priority,
  zoomEnter = false,
  compact = false,
}: {
  readonly title: SpotlightStory;
  readonly className?: string;
  readonly glyphClassName?: string;
  readonly priority?: boolean;
  readonly zoomEnter?: boolean;
  readonly compact?: boolean;
}) {
  const hasRenderableCover = isRenderableCoverUrl(title.coverImage);
  return (
    <span
      aria-hidden="true"
      data-ink-enter={zoomEnter ? "zoom" : undefined}
      className={cn("ink-cover ink-sheen relative block overflow-hidden border border-line bg-panel", className)}
    >
      {hasRenderableCover && title.coverImage ? (
        <CoverImage
          src={title.coverImage}
          alt=""
          priority={priority}
          srcSet={coverStandardSrcSet(title.coverImage)}
          // 표지 열은 콘텐츠 폭의 최대 46%다. wide 컨테이너의 상한과 좌우 여백을 함께 반영한다.
          sizes={priority
              ? "(max-width: 36rem) calc((100vw - 2.75rem) * 0.412), (min-width: 1320px) calc((1320px - 4rem) * 0.46), (min-width: 1280px) calc((100vw - 4rem) * 0.46), (min-width: 640px) calc((100vw - 3rem) * 0.46), calc((100vw - 2rem) * 0.46)"
            : "3rem"}
          className="absolute inset-0 size-full object-cover"
          fallback={<PosterFallback title={title} className={glyphClassName} compact={compact} />}
        />
      ) : (
        <PosterFallback title={title} className={glyphClassName} compact={compact} />
      )}
    </span>
  );
}

export interface DiscoverSpotlightProps {
  readonly snapshot: DiscoverHomeSnapshot | null;
  readonly loading: boolean;
}

/** 실제 대표작 이미지를 먼저 보여 주며, 회차를 추정하지 않고 작품 상세로 연결한다. */
export function DiscoverSpotlight({ snapshot, loading }: DiscoverSpotlightProps) {
  const bt = useBilingual("DiscoverSpotlight");
  const articleRef = useRef<HTMLElement>(null);
  const switchButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [opening] = useState(readOpeningStory);
  const pick = snapshot ? pickDiscoverSpotlight(snapshot) : loading && opening ? { lead: opening, more: [] } : null;

  if (!pick) {
    if (!loading) return null;
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={bt("대표 작품을 불러오는 중", "Loading the featured story")}
        className="discover-spotlight-loading"
      >
        <div className="discover-spotlight-loading-art skeleton" aria-hidden="true" />
        <div className="discover-spotlight-loading-copy" aria-hidden="true">
          <span data-slot="skeleton" className="skeleton block h-4 w-24 rounded" />
          <span data-slot="skeleton" className="skeleton mt-3 block h-8 w-4/5 rounded" />
          <span data-slot="skeleton" className="skeleton mt-3 block h-4 w-3/5 rounded" />
        </div>
      </div>
    );
  }

  const { lead, more } = pick;
  const stageCandidates = [lead, ...more.slice(0, 2)];
  const safeIndex = selectedIndex < stageCandidates.length ? selectedIndex : 0;
  const active = stageCandidates[safeIndex] ?? lead;
  const activeGenres = Array.isArray(active.genres) ? active.genres : [];
  const coverLabel = [activeGenres[0] || "STUDIO", active.title, active.author].filter(Boolean).join(" ");
  const viewStoryLabel = bt("작품 보기", "View story");
  const spotlightSpectrum = spectrumGradient(activeGenres, 90);
  const spotlightTint = activeGenres[0]
    ? genreColor(activeGenres[0], 0.72)
    : "var(--spectrum-domain-pigment, var(--color-accent))";
  const rating = active.stats?.ratingAvg ?? 0;
  const meta = [
    active.author,
    activeGenres.slice(0, 2).join("·"),
    active.status ? bt(...STATUS_LABEL[active.status]) : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    const node = articleRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const nx = xRatio - 0.5;
    const ny = yRatio - 0.5;
    node.dataset.spotlightHover = "true";
    node.style.setProperty("--tilt-rx", `${(-ny * 2.6).toFixed(2)}deg`);
    node.style.setProperty("--tilt-ry", `${(nx * 3.0).toFixed(2)}deg`);
    node.style.setProperty("--spot-x", `${(xRatio * 100).toFixed(1)}%`);
    node.style.setProperty("--spot-y", `${(yRatio * 100).toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    const node = articleRef.current;
    if (!node) return;
    delete node.dataset.spotlightHover;
    node.style.setProperty("--tilt-rx", "0deg");
    node.style.setProperty("--tilt-ry", "0deg");
    node.style.removeProperty("--spot-x");
    node.style.removeProperty("--spot-y");
  };

  const handleSwitchKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = stageCandidates.length;
    if (count <= 1) return;
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") {
      nextIdx = (idx + 1) % count;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (idx - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = count - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    setSelectedIndex(nextIdx);
    switchButtonRefs.current[nextIdx]?.focus();
  };

  return (
    <article
      ref={articleRef}
      aria-labelledby="discover-spotlight-title"
      data-discover-spotlight=""
      data-spotlight-slot={safeIndex}
      data-ink-enter="panel"
      style={{
        "--ink-radius": "16px",
        "--spotlight-spectrum": spotlightSpectrum,
        "--spotlight-tint": spotlightTint,
      } as CSSProperties}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="discover-spotlight ink-stage-tilt"
    >
      <div className="discover-spotlight-stage">
        <span aria-hidden="true" className="discover-spotlight__prism-rim" />
        <Link href={`/title/${active.slug}`} className="discover-room-cover"
          aria-label={`${coverLabel} ${bt("표지로 작품 열기", "Open story from the cover")}`}>
          <Poster
            key={active.slug}
            title={active}
            priority
            zoomEnter={safeIndex === 0}
            className="discover-spotlight-art discover-spotlight-art-fade"
            glyphClassName="text-7xl"
          />
        </Link>
        <span aria-hidden="true" className="discover-spotlight-scrim" />
        <span aria-hidden="true" className="discover-spotlight__specular-glow" />
        <div className="discover-spotlight-copy">
          <div key={`copy-${active.slug}`} className="ink-cascade flex w-full flex-col items-start">
            <div className="discover-spotlight-topline">
              <p className="discover-spotlight-kicker">
                <span className="font-display tabular-nums text-fg-3">
                  {String(safeIndex + 1).padStart(2, "0")}
                </span>
                <span>{bt("오늘 만날 이야기", "Today's story")}</span>
              </p>
              {rating > 0 ? (
                <span
                  className="discover-spotlight-rating tabular-nums"
                  aria-label={bt(`평균 평점 ${rating.toFixed(1)}`, `Average rating ${rating.toFixed(1)}`)}
                >
                  <Star size={13} strokeWidth={1.5} aria-hidden="true" />
                  {rating.toFixed(1)}
                </span>
              ) : null}
              {stageCandidates.length > 1 ? (
                <span aria-hidden="true" className="discover-spotlight-progress">
                  {stageCandidates.map((candidate, idx) => (
                    <span
                      key={candidate.id}
                      data-active={idx === safeIndex ? "true" : undefined}
                      className="discover-spotlight-progress__dot"
                    />
                  ))}
                </span>
              ) : null}
            </div>
            <h2 id="discover-spotlight-title">{active.title}</h2>
            <p className="discover-spotlight-meta">{meta}</p>
            {active.synopsis ? <p className="discover-spotlight-synopsis">{active.synopsis}</p> : null}
          </div>
          <div className="discover-spotlight-cta-row">
            <Link
              href={`/title/${active.slug}`}
              aria-label={`${active.title} ${viewStoryLabel}`}
              className="discover-spotlight-action fx-sheen ink-arrow"
            >
              {viewStoryLabel}
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
            {stageCandidates.length > 1 ? (
              <div
                role="group"
                aria-label={bt("대표 추천 전환", "Switch featured story")}
                className="discover-spotlight-switcher"
              >
                {stageCandidates.map((candidate, idx) => {
                  const current = idx === safeIndex;
                  const slotNumber = String(idx + 1).padStart(2, "0");
                  return (
                    <button
                      key={candidate.id}
                      ref={(element) => {
                        switchButtonRefs.current[idx] = element;
                      }}
                      type="button"
                      aria-pressed={current}
                      aria-label={bt(
                        `${slotNumber} 추천: ${candidate.title}`,
                        `${slotNumber} Featured: ${candidate.title}`,
                      )}
                      onClick={() => setSelectedIndex(idx)}
                      onKeyDown={(event) => handleSwitchKeyDown(event, idx)}
                      className="discover-spotlight-switch-btn font-display tabular-nums"
                    >
                      {slotNumber}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {!snapshot && loading ? (
        <div className="discover-spotlight-more" aria-hidden="true">
          <span className="skeleton block h-12" />
        </div>
      ) : more.length > 0 ? (
        <details className="discover-spotlight-more">
          <summary>
            {bt("함께 추천하는 작품", "More story picks")}
            <span aria-hidden="true">＋</span>
          </summary>
          <ul className="discover-spotlight-more-list">
            {more.map((title) => (
              <li key={title.id}>
                <Link href={`/title/${title.slug}`} className="discover-spotlight-more-link ink-frame">
                  <Poster title={title} compact className="aspect-[3/4] w-10 shrink-0 rounded-lg" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-fg">{title.title}</span>
                    <span className="block truncate text-xs text-fg-2">
                      {(Array.isArray(title.genres) ? title.genres : []).slice(0, 2).join("·")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}
