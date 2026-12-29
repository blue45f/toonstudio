import { useEffect, useRef, useState, type FocusEvent, type PointerEvent, type RefObject } from "react";
import { playSfx, triggerParticleBurst } from "@/shared/fx";

import { AvailabilityDots, PlatformTags } from "./availability";
import { bestPricing } from "./availability-utils";
import { BookmarkButton } from "./bookmark-button";
import { coverGridPriority } from "./cover-image-sizing";
import { TitlePoster } from "./title-poster";
import { CampusObjectSource } from "./spatial-campus/CampusObjectSource";
import { Card3D } from "./ui/card-3d";
import { GenreChip } from "./ui/chip";
import { GenreSpectrum } from "./ui/spectrum-bar";
import { RatingInline } from "./ui/stars";

import type { Title } from "@/shared/lib/types";

import { genreEn, STATUS_EN } from "@/shared/lib/catalog-names-en";
import { isRenderableCoverUrl, proxiedCoverSrc } from "@/shared/lib/cover-proxy";
import { ratingIsEstimated, statsAreEstimated } from "@/shared/lib/estimate";
import { reducedMotion } from "@/shared/hooks/use-in-view";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useIsBookmarked } from "@/shared/lib/store";
import { STATUS_LABEL } from "@/shared/lib/taxonomy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  armTitleCoverTransition,
  canUseSafeCoverViewTransition,
} from "@/shared/navigation/title-cover-transition-name";

// 작품 카드 탭 — 탭 지점에 파티클 "팡" + 'pop' 효과음. 전역 클릭 'tick' 은 [data-no-sfx] 로
// 억제하고 여기서 'pop' 만 울린다(중복 방지). 북마크 등 카드 내부 컨트롤 탭에는 반응하지 않는다.
function popOnTitleTap(event: React.PointerEvent<HTMLElement>) {
  if (event.defaultPrevented) return;
  // 카드 안의 다른 인터랙티브 요소(북마크 버튼 등)에서 시작한 탭은 제외.
  const interactive = (event.target as Element | null)?.closest?.("button, [data-no-sfx-skip]");
  if (interactive && interactive !== event.currentTarget) return;
  playSfx("pop");
  triggerParticleBurst(event.clientX, event.clientY, { count: 14, spread: 0.85 });
}

// 카드 전체를 덮는 "stretched link" — 카드는 <a> 안에 <button> 을 중첩하지 않는다(nested-interactive
// a11y 위반 회피). 링크는 카드 영역을 절대 위치로 덮어 단일 클릭 타깃이 되고, 북마크/연령 버튼은
// 형제로 더 높은 z-index 에 올려 링크 위에서 독립 동작한다(키보드 탭 순서도 정상).
function StretchedTitleLink({
  title,
  posterRef,
}: {
  title: Title;
  posterRef: RefObject<HTMLDivElement | null>;
}) {
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (dwellTimerRef.current !== null) {
        clearTimeout(dwellTimerRef.current);
        dwellTimerRef.current = null;
      }
    };
  }, []);
  const triggerPrefetch = () => {
    void import("@/shared/navigation/predictive-prefetch")
      .then((mod) => {
        if (!mountedRef.current) return;
        mod.prefetchCatalogTitleIntent({
          slug: title.slug,
          coverImage: title.coverImage,
        });
      })
      .catch(() => {
        // 선택적 선제 로딩 실패는 탐색 흐름을 막지 않는다.
      });
  };
  const cancelDwell = () => {
    if (dwellTimerRef.current !== null) {
      clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
  };
  const armDwell = () => {
    cancelDwell();
    dwellTimerRef.current = setTimeout(() => {
      dwellTimerRef.current = null;
      triggerPrefetch();
    }, 85);
  };

  return (
    <Link
      data-app-tooltip-exclude="true"
      href={`/title/${title.slug}`}
      viewTransition={canUseSafeCoverViewTransition()}
      data-route-return-focus={`catalog-title:${title.id}`}
      data-no-sfx
      onMouseEnter={armDwell}
      onMouseLeave={cancelDwell}
      onFocus={triggerPrefetch}
      onBlur={cancelDwell}
      onPointerDown={popOnTitleTap}
      onClick={() => armTitleCoverTransition(posterRef.current, title.slug)}
      aria-label={title.title}
      className="absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
    />
  );
}

// 표지 호버 빛 스윕 — group-hover 시 비스듬한 반투명 띠가 표지를 좌→우로 한 번 가로지른다.
// Tailwind v4 의 group-hover 는 (hover: hover) 미디어 게이트가 걸려 터치 기기에선 발화하지 않고,
// motion-safe 로 reduced-motion 도 제외된다. 부모는 relative + overflow-hidden 이어야 한다.
function CoverSheen() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(108deg,transparent_30%,oklch(1_0_0/0.16)_50%,transparent_70%)] opacity-0 motion-safe:group-hover:[animation:card-sheen_0.85s_var(--ease-out-quint)]"
    />
  );
}

// 표지에 손을 올리면(또는 초점이 오면) 연재 상태와 줄거리가 표지 위로 떠오른다.
// 카드 아래에는 고르는 데 쓰는 한 줄(별점·값·볼 수 있는 곳)만 남긴다. 손가락으로 쓰는 기기에서는 상세 화면이 줄거리를 맡는다.
function CoverStory({ title }: { title: Title }) {
  const bt = useBilingual("title-card");
  if (!title.synopsis) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] hidden flex-col gap-1 bg-scrim/85 px-3 pb-10 pt-11 text-xs text-on-scrim invisible opacity-0 transition-opacity duration-200 motion-reduce:transition-none [mask-image:linear-gradient(to_bottom,black_72%,transparent)] group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 pointer-fine:flex">
      <span className="tabular-nums">
        {bt(STATUS_LABEL[title.status], STATUS_EN[title.status])} · {title.releaseYear}
      </span>
      <p className="line-clamp-4 leading-relaxed [word-break:keep-all]">{title.synopsis}</p>
    </div>
  );
}

const MAX_FLIPBOOK_FRAMES = 3;
const FLIPBOOK_INTERVAL_MS = 1000;

function resolveFlipbookFrames(
  coverImage: string | undefined,
  previewImages: readonly string[] | undefined,
): string[] {
  if (!previewImages || previewImages.length === 0) return [];
  const seen = new Set<string>();
  const frames: string[] = [];
  const push = (candidate: string | undefined) => {
    if (!candidate) return;
    const trimmed = candidate.trim();
    if (!trimmed || seen.has(trimmed) || !isRenderableCoverUrl(trimmed)) return;
    seen.add(trimmed);
    frames.push(trimmed);
  };
  push(coverImage);
  for (const item of previewImages) {
    if (frames.length >= MAX_FLIPBOOK_FRAMES) break;
    push(item);
  }
  return frames.length >= 2 ? frames : [];
}

function useCoverFlipbook(
  coverImage: string | undefined,
  previewImages: readonly string[] | undefined,
) {
  const [failedSrcs, setFailedSrcs] = useState<string[]>([]);
  const [active, setActive] = useState(false);
  const [hasRevealed, setHasRevealed] = useState(false);
  const [cutIndex, setCutIndex] = useState(0);
  const [motionReduced, setMotionReduced] = useState(() => reducedMotion());

  const candidateFrames = resolveFlipbookFrames(coverImage, previewImages);
  const frames = candidateFrames.filter((src) => !failedSrcs.includes(src));
  const enabled = frames.length >= 2;
  const safeIndex = enabled ? cutIndex % frames.length : 0;

  useEffect(() => {
    if (typeof window === "undefined" || typeof globalThis.matchMedia !== "function") return;
    const mq = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMotionReduced(mq.matches);
    sync();
    if (typeof mq.addEventListener !== "function") return;
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!enabled || !active || motionReduced || reducedMotion()) return;
    const timer = setInterval(() => {
      setCutIndex((prev) => (prev + 1) % frames.length);
    }, FLIPBOOK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active, enabled, frames.length, motionReduced]);

  const start = () => {
    if (!enabled) return;
    setActive(true);
    setHasRevealed(true);
  };

  const stop = () => {
    setActive(false);
    setCutIndex(0);
  };

  const onPointerEnter = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    start();
  };

  const onFocusCapture = () => {
    start();
  };

  const onBlurCapture = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    stop();
  };

  const onFrameError = (src: string) => {
    setFailedSrcs((prev) => (prev.includes(src) ? prev : [...prev, src]));
    setCutIndex(0);
  };

  return {
    enabled,
    frames,
    safeIndex,
    active,
    hasRevealed,
    onPointerEnter,
    onPointerLeave: stop,
    onFocusCapture,
    onBlurCapture,
    onFrameError,
  };
}

function CoverFlipbookFrames({
  coverImage,
  frames,
  safeIndex,
  hasRevealed,
  onFrameError,
}: {
  coverImage: string | undefined;
  frames: readonly string[];
  safeIndex: number;
  hasRevealed: boolean;
  onFrameError: (src: string) => void;
}) {
  if (!hasRevealed || frames.length < 2) return null;
  const trimmedCover = coverImage?.trim();
  return (
    <>
      {frames.map((src, index) => {
        if (index === 0 && src === trimmedCover) return null;
        return (
          <img
            key={src}
            src={proxiedCoverSrc(src)}
            alt=""
            aria-hidden="true"
            width={360}
            height={480}
            loading="lazy"
            decoding="async"
            data-flipbook-frame={index}
            onError={() => onFrameError(src)}
            onLoad={(event) => {
              if (event.currentTarget.complete && event.currentTarget.naturalWidth === 0) {
                onFrameError(src);
              }
            }}
            className={cn(
              "pointer-events-none absolute inset-0 z-[2] size-full object-cover transition-opacity duration-300 motion-reduce:transition-none",
              index === safeIndex ? "opacity-100" : "opacity-0",
            )}
          />
        );
      })}
    </>
  );
}

function CoverFlipbookDots({
  count,
  safeIndex,
  active,
}: {
  count: number;
  safeIndex: number;
  active: boolean;
}) {
  if (count < 2) return null;
  return (
    <span
      aria-hidden="true"
      data-flipbook-dots=""
      data-flipbook-index={safeIndex}
      data-flipbook-count={count}
      data-flipbook-active={active ? "true" : "false"}
      className="pointer-events-none absolute inset-x-0 bottom-2.5 z-[6] flex justify-center"
    >
      <span className="inline-flex items-center gap-1.5 rounded-full bg-scrim/60 px-2 py-1">
        {Array.from({ length: count }, (_, idx) => (
          <span
            key={idx}
            data-flipbook-dot={idx === safeIndex ? "active" : "idle"}
            className={cn(
              "h-1.5 rounded-full transition-[width,opacity] duration-200 motion-reduce:transition-none",
              idx === safeIndex ? "w-3.5 bg-on-scrim opacity-100" : "w-1.5 bg-on-scrim/55 opacity-80",
            )}
          />
        ))}
      </span>
    </span>
  );
}

// 표준 그리드 카드 — 포스터 + 메타.
// feature: 그리드의 리드 카드(가로 에디토리얼 레이아웃, 2칸 span).
//   균일한 카드 매트릭스를 깨는 비대칭 리듬용.
// 표지 계약(S3-16): TitleCard에는 priority prop이 없다. 그리드(목록을 렌더링하는
// 쪽)가 index를 넘기면 첫 행(coverGridPriority)만 priority로 도출한다 — 개별
// 호출자가 첫 페인트 표지를 임의로 eager로 만드는 재량을 없앤다.
export function TitleCard({
  title,
  rank,
  size = "md",
  feature = false,
  hideOverlayText,
  className,
  index,
  previewImages,
}: {
  title: Title;
  rank?: number;
  size?: "sm" | "md" | "lg";
  feature?: boolean;
  /** 좁은 레일에서 표지 위 암막·중복 텍스트를 숨기고 아트 중심(제목+대표 장르/평점 1줄)으로 압축한다. */
  hideOverlayText?: boolean;
  className?: string;
  /** 그리드 안에서의 0-base 위치 — 그리드만 넘긴다. 첫 행이면 표지가 priority가 된다. */
  index?: number;
  /** 호버·포커스 시 넘겨 볼 추가 미리보기 컷 이미지 목록(최대 3컷, 단일 표지 카드와 호환). */
  previewImages?: readonly string[];
}) {
  const posterRef = useRef<HTMLDivElement>(null);
  const priority = index != null ? coverGridPriority(index) : undefined;
  const bt = useBilingual("title-card");
  const price = bestPricing(title.availability);
  const artFirst = hideOverlayText ?? size === "sm";
  const primaryGenre = title.genres[0];
  const flipbook = useCoverFlipbook(
    title.coverImage,
    title.ageRating === "19" ? undefined : previewImages,
  );
  // 이미 관심 등록된 작품은 북마크를 상시 노출(그리드에서 한눈에 식별), 그 외엔 호버/포커스 시 노출.
  const saved = useIsBookmarked(title.id);
  const bookmarkReveal = saved
    ? "opacity-100"
    : "opacity-0 pointer-coarse:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100";

  if (feature) {
    return (
      <Card3D
        maxTilt={4.5}
        scale={1.015}
        className={cn("group relative block rounded-2xl", className)}
        onPointerEnter={flipbook.onPointerEnter}
        onPointerLeave={flipbook.onPointerLeave}
        onFocusCapture={flipbook.onFocusCapture}
        onBlurCapture={flipbook.onBlurCapture}
      >
      <CampusObjectSource objects={[{
                id: title.id,
                title: title.title,
                href: `/title/${encodeURIComponent(title.slug)}`,
                kind: "story",
                exposure: "public",
              }]} />
        <article className="relative flex transform-gpu gap-4 overflow-hidden rounded-2xl border border-line/70 bg-panel/40 p-3 backface-hidden transition-[box-shadow,border-color] duration-200 surface-hl group-hover:border-line-strong group-hover:shadow-[0_22px_48px_-16px_oklch(0.14_0.02_68/0.45)] group-focus-within:border-line-strong">
          <div ref={posterRef} className="relative w-[38%] max-w-[8.5rem] shrink-0 overflow-hidden rounded-[0.9rem]">
            <div className="relative transition-transform duration-300 ease-out-expo group-hover:scale-[1.04]">
              <TitlePoster title={title} size={size} rank={rank} priority={priority} />
              <CoverFlipbookFrames
                coverImage={title.coverImage}
                frames={flipbook.frames}
                safeIndex={flipbook.safeIndex}
                hasRevealed={flipbook.hasRevealed}
                onFrameError={flipbook.onFrameError}
              />
            </div>
            <CoverFlipbookDots
              count={flipbook.frames.length}
              safeIndex={flipbook.safeIndex}
              active={flipbook.active}
            />
            <CoverSheen />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
            <div className="flex flex-wrap gap-1.5">
              {title.genres.slice(0, 2).map((g) => (
                <GenreChip key={g} genre={g} size="sm" />
              ))}
            </div>
            <h3 className="text-pretty text-base font-bold leading-tight text-fg transition-colors group-hover:text-accent">
              {title.title}
            </h3>
            <p className="line-clamp-3 text-xs leading-relaxed text-fg-2">{title.synopsis}</p>
            <div className="mt-auto flex items-center justify-between gap-2 pt-1">
              <RatingInline
                value={title.stats.ratingAvg}
                estimated={ratingIsEstimated(title)}
                size="xs"
              />
              <span className={cn("shrink-0 text-xs font-medium", price.tone)}>{bt(price.label, price.labelEn)}</span>
            </div>
            <GenreSpectrum
              genres={title.genres}
              height={4}
              label={`${title.title} 장르`}
              className="mt-1"
            />
          </div>
        </article>
        <StretchedTitleLink title={title} posterRef={posterRef} />
        <div
          data-title-card-bookmark=""
          className={cn("absolute right-2 top-2 z-20 transition-opacity duration-150", bookmarkReveal)}
        >
          <BookmarkButton titleId={title.id} size={14} />
        </div>
      </Card3D>
    );
  }

  return (
    <Card3D
      maxTilt={4.5}
      scale={1.015}
      className={cn("group relative block rounded-2xl", className)}
      onPointerEnter={flipbook.onPointerEnter}
      onPointerLeave={flipbook.onPointerLeave}
      onFocusCapture={flipbook.onFocusCapture}
      onBlurCapture={flipbook.onBlurCapture}
    >
    <CampusObjectSource objects={[{
              id: title.id,
              title: title.title,
              href: `/title/${encodeURIComponent(title.slug)}`,
              kind: "story",
              exposure: "public",
            }]} />
      <article className="relative block rounded-2xl" data-art-first={artFirst ? "true" : undefined}>
        <div className="relative transform-gpu overflow-hidden rounded-2xl border border-line/70 bg-panel/35 p-1 backface-hidden transition-[box-shadow,border-color] duration-200 group-hover:border-line-strong group-hover:shadow-[0_20px_45px_-18px_oklch(0.14_0.02_68/0.4)] group-focus-within:border-line-strong">
          <div ref={posterRef} className="relative overflow-hidden rounded-[0.9rem] transition-transform duration-300 ease-out-expo group-hover:scale-[1.035]">
            <TitlePoster
              title={title}
              size={size}
              rank={rank}
              priority={priority}
              titleAs={artFirst ? "div" : "h3"}
              hideOverlayText={artFirst}
            />
            <CoverFlipbookFrames
              coverImage={title.coverImage}
              frames={flipbook.frames}
              safeIndex={flipbook.safeIndex}
              hasRevealed={flipbook.hasRevealed}
              onFrameError={flipbook.onFrameError}
            />
            {artFirst ? null : <CoverStory title={title} />}
            <CoverFlipbookDots
              count={flipbook.frames.length}
              safeIndex={flipbook.safeIndex}
              active={flipbook.active}
            />
            <CoverSheen />
          </div>
          {/* 호버 보더 */}
          <div className="pointer-events-none absolute inset-1 rounded-[0.9rem] ring-1 ring-inset ring-transparent transition-colors duration-200 group-hover:ring-accent/50" />
          <GenreSpectrum
            genres={title.genres}
            height={3}
            className="absolute inset-x-1 bottom-1 rounded-xl opacity-90"
          />
        </div>

        {artFirst ? (
          <div className="mt-2 flex flex-col gap-1 px-1">
            <h3 className="line-clamp-2 text-pretty text-sm font-semibold leading-snug text-fg [word-break:keep-all] transition-colors group-hover:text-accent">
              {title.title}
            </h3>
            <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
              {primaryGenre ? (
                <span className="min-w-0 truncate text-xs text-fg-2">{bt(primaryGenre, genreEn(primaryGenre))}</span>
              ) : (
                <span className="min-w-0 truncate text-xs text-fg-3">{bt(STATUS_LABEL[title.status], STATUS_EN[title.status])}</span>
              )}
              <RatingInline value={title.stats.ratingAvg} estimated={ratingIsEstimated(title)} size="xs" />
            </div>
          </div>
        ) : (
          <div className="mt-2 flex min-h-6 items-center justify-between gap-2 px-1.5">
            <span className="flex min-w-0 items-center gap-2">
              <RatingInline value={title.stats.ratingAvg} estimated={ratingIsEstimated(title)} size="xs" />
              {title.availability.length > 0 ? (
                <span className={cn("truncate text-xs font-medium", price.tone)}>{bt(price.label, price.labelEn)}</span>
              ) : (
                <span className="truncate text-xs text-fg-2">{bt(STATUS_LABEL[title.status], STATUS_EN[title.status])}</span>
              )}
            </span>
            <AvailabilityDots availability={title.availability} max={3} className="shrink-0" />
          </div>
        )}

        <StretchedTitleLink title={title} posterRef={posterRef} />
        <div
          data-title-card-bookmark=""
          className={cn("absolute right-2 top-2 z-20 transition-opacity duration-150", bookmarkReveal)}
        >
          <BookmarkButton titleId={title.id} size={14} />
        </div>
      </article>
    </Card3D>
  );
}

// 가로 리스트 행 (검색결과/리뷰목록 등 밀도 높은 맥락)
export function TitleRow({ title, className }: { title: Title; className?: string }) {
  const bt = useBilingual("title-card");
  const price = bestPricing(title.availability);
  return (
    <Link
      href={`/title/${title.slug}`}
      data-route-return-focus={`catalog-title-row:${title.id}`}
      data-no-sfx
      onPointerDown={popOnTitleTap}
      className={cn(
        "fx-press group flex gap-3.5 rounded-xl border border-line bg-card/85 p-3 transition-colors duration-150 hover:border-line-strong hover:bg-raised",
        className
      )}
    >
      <CampusObjectSource objects={[{
        id: title.id,
        title: title.title,
        href: `/title/${encodeURIComponent(title.slug)}`,
        kind: "story",
        exposure: "public",
      }]} />
      <div className="w-16 shrink-0 sm:w-20">
        <TitlePoster title={title} size="sm" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 truncate text-[0.95rem] font-semibold text-fg transition-colors group-hover:text-accent">
            {title.title}
          </h3>
          {title.availability.length > 0 ? (
            <span className={cn("shrink-0 text-xs font-medium", price.tone)}>{bt(price.label, price.labelEn)}</span>
          ) : null}
        </div>
        <p className="line-clamp-2 text-xs leading-relaxed text-fg-2">{title.synopsis}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1">
          <RatingInline
            value={title.stats.ratingAvg}
            count={statsAreEstimated(title) ? undefined : title.stats.ratingCount}
            estimated={ratingIsEstimated(title)}
            size="xs"
          />
          {title.genres.slice(0, 2).map((g) => (
            <GenreChip key={g} genre={g} size="sm" />
          ))}
          <PlatformTags availability={title.availability} className="ml-auto shrink-0" max={2} />
        </div>
      </div>
    </Link>
  );
}
