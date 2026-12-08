import { AdultOverlay } from "./adult-overlay";
import { CoverImage } from "./cover-image";
import { COVER_GRID_SIZES, COVER_HERO_SIZES } from "./cover-image-sizing";
import { EditorialCoverMotif } from "./editorial-cover-motif";

import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { useT } from "@/shared/lib/i18n";

import type { Title } from "@/shared/lib/types";

import { cx } from "@/shared/lib/cx";

const SIZE = {
  sm: { pad: "p-2.5", title: "text-sm leading-[1.15]", type: "text-xs", wm: "text-[3.8rem]" },
  md: { pad: "p-3", title: "text-base leading-[1.12]", type: "text-xs", wm: "text-[5.3rem]" },
  lg: { pad: "p-4", title: "text-xl leading-[1.1]", type: "text-xs", wm: "text-[7.4rem]" },
  hero: { pad: "p-2 sm:p-3 lg:p-5", title: "text-sm leading-[1.1] sm:text-xl lg:text-3xl", type: "text-xs sm:text-xs lg:text-sm", wm: "text-[3.8rem] sm:text-[7.4rem] lg:text-[10.5rem]" },
} as const;

// 타이포그래픽 커버 — 실제 이미지 대신 장르 그라디언트 + 활자 포스터.
// 표지 계약(S3-16): 이 포스터 자체(틴트 그라디언트+제목·저자 타이포)가 즉시 보이는
// 폴백이다 — 실제 이미지는 그 위로 페이드-인하고, 실패하면 포스터가 그대로 남는다.
// sizes는 size에서 자동 도출한다(그리드=COVER_GRID_SIZES, hero=COVER_HERO_SIZES).
// srcSet도 호출자가 적지 않는다 — 명시 srcSet이 없으면 coverImage에서 표준 폭
// srcSet(cover-proxy.ts COVER_STANDARD_WIDTHS)을 자동 생성해, 브라우저가 sizes와
// 함께 카드 폭에 맞는 폭만 수신하게 한다. 프록시를 타지 않는 표지는 자동 생성이
// undefined를 돌려주어 srcSet 없이 기존 단일 src로 동작한다.
// priority는 단독 대형 표지(상세·히어로)용이고, 그리드 안에서는 TitleCard가
// index로 도출해 넘긴다 — 그리드 호출자가 priority를 직접 정하지 않는다.
export function TitlePoster({
  title,
  size = "md",
  className,
  rank,
  priority,
  sizes,
  srcSet,
  unframed = false,
  titleAs: TitleTag = "h3",
  hideOverlayText = false,
}: {
  title: Title;
  size?: keyof typeof SIZE;
  className?: string;
  rank?: number;
  priority?: boolean;
  sizes?: string;
  srcSet?: string;
  unframed?: boolean;
  // 표지 오버레이 제목의 시맨틱 태그. 상위 카드가 별도 제목을 가질 땐 "div"로 내려 heading 중복/순서 위반 방지.
  titleAs?: "h2" | "h3" | "div";
  // 인접한 카드 본문이 제목·저자를 이미 표시할 때 표지 이미지 위의 암막·배지·중복 제목 오버레이를 숨긴다.
  hideOverlayText?: boolean;
}) {
  const t = useT();
  const s = SIZE[size];
  const primaryGenre = title.genres?.[0];
  const isNovel = title.type === "webnovel";
  const hasRenderableCover = isRenderableCoverUrl(title.coverImage);
  const showCleanArt = Boolean(hideOverlayText && hasRenderableCover);
  const glyph = title.title.replace(/[^가-힣A-Za-z0-9]/g, "").charAt(0) || "W";
  const glyphNode = (
    <div
      data-cover-fallback="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden="true"
    >
      <EditorialCoverMotif
        genres={title.genres}
        className="absolute inset-0 size-full text-[oklch(0.96_0.012_85/0.28)]"
      />
      <div
        className={cx(
          "absolute -right-3 top-1 select-none font-bold leading-none text-[oklch(0.96_0.012_85/0.22)]",
          isNovel ? "font-serif" : "font-display",
          s.wm
        )}
      >
        {glyph}
      </div>
    </div>
  );
  const cleanArtFallback = (
    <div
      data-cover-fallback="true"
      className={cx("absolute inset-0 flex flex-col justify-between", s.pad)}
    >
      {glyphNode}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[linear-gradient(to_bottom,oklch(0.96_0.012_85/0.34),oklch(0.96_0.012_85/0.08))]" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,oklch(0.14_0.015_70/0)_22%,oklch(0.14_0.015_70/0.82)_100%)]"
      />
      <div className="relative flex items-start justify-between gap-1">
        {primaryGenre ? (
          <span className="inline-flex max-w-full truncate rounded-md border border-[oklch(0.96_0.012_85/0.32)] bg-[oklch(0.14_0.015_70/0.52)] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-[oklch(0.97_0.012_85)]">
            {primaryGenre}
          </span>
        ) : (
          <span aria-hidden="true" />
        )}
      </div>
      <span
        className={cx(
          "relative line-clamp-3 text-balance font-bold text-[oklch(0.97_0.012_85)] drop-shadow-[0_1px_8px_oklch(0.1_0.02_70/0.72)]",
          isNovel ? "font-serif" : "",
          s.title
        )}
      >
        {title.title}
      </span>
    </div>
  );

  return (
    <div
      className={cx(
        "relative aspect-[3/4] w-full overflow-hidden bg-card shadow-[inset_0_1px_0_oklch(1_0_0/0.14)]",
        !unframed && "rounded-xl border border-[oklch(0.95_0.01_85/0.16)]",
        className
      )}
      style={{
        background: buildSafeCoverBackground({ cover: title.cover, genres: title.genres, angleDeg: 145 }),
      }}
    >
      {hasRenderableCover && title.coverImage && (
        <CoverImage
          src={title.coverImage}
          alt={`${title.title} 표지`}
          fallback={showCleanArt ? cleanArtFallback : glyphNode}
          priority={priority}
          sizes={sizes ?? (size === "hero" ? COVER_HERO_SIZES : COVER_GRID_SIZES)}
          srcSet={srcSet ?? coverStandardSrcSet(title.coverImage)}
          className="absolute inset-0 size-full object-cover contrast-[1.03] saturate-[1.04]"
        />
      )}

      {!showCleanArt && (
        <>
          <div
            className="absolute inset-0"
            style={{
              background: hasRenderableCover
                ? "linear-gradient(to top, oklch(0.13 0.012 70 / 0.86), oklch(0.13 0.012 70 / 0.22) 46%, oklch(0.13 0.012 70 / 0.08)), radial-gradient(120% 80% at 16% 0%, oklch(0.95 0.01 85 / 0.24), transparent 56%)"
                : "radial-gradient(120% 80% at 15% 0%, oklch(0.98 0.01 85 / 0.2), transparent 54%), linear-gradient(to top, oklch(0.13 0.012 70 / 0.82), oklch(0.13 0.012 70 / 0.2) 48%, transparent)",
            }}
          />
          <div className="noise pointer-events-none absolute inset-0 opacity-[0.12]" aria-hidden />

          {!hasRenderableCover && glyphNode}

          <div className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[linear-gradient(to_bottom,oklch(0.95_0.01_85/0.26),oklch(0.72_0.185_42/0.75),oklch(0.95_0.01_85/0.14))]" />
          <div className="pointer-events-none absolute left-3 right-3 top-3 h-px bg-[oklch(0.95_0.01_85/0.28)]" />
          <div className="pointer-events-none absolute bottom-3 right-3 h-10 w-px bg-[oklch(0.95_0.01_85/0.2)]" />

          <div className={cx("absolute top-0 flex items-center gap-1.5", rank != null ? "left-11" : "left-0", s.pad)}>
            <span
              className={cx(
                "shrink-0 whitespace-nowrap rounded-md border border-[oklch(0.95_0.01_85/0.28)] bg-[oklch(0.16_0.01_70/0.86)] px-1.5 py-0.5 font-display font-semibold text-[oklch(0.95_0.01_85/0.94)]",
                s.type
              )}
            >
              {t(isNovel ? "titleFilter.option.type.webnovel" : "titleFilter.option.type.webtoon")}
            </span>
          </div>
        </>
      )}

      {rank != null && (
        <div
          data-title-poster-rank={rank}
          className="absolute left-2 top-2 z-[2] rounded-lg border border-[oklch(0.95_0.01_85/0.22)] bg-[oklch(0.16_0.01_70/0.62)] px-1.5 py-1 numeral tabular-nums text-2xl leading-none text-[oklch(0.95_0.01_85)] shadow-[0_8px_18px_-12px_oklch(0.1_0.02_70/0.8)] backdrop-blur-sm [-webkit-backdrop-filter:blur(4px)]"
        >
          {rank}
        </div>
      )}

      {!showCleanArt && (
        <div className={cx("absolute inset-x-0 bottom-0 flex flex-col gap-1", s.pad)}>
          <TitleTag
            className={cx(
              "text-balance line-clamp-3 font-bold text-[oklch(0.97_0.012_85)] drop-shadow-[0_1px_8px_oklch(0.1_0.02_70/0.72)]",
              isNovel ? "font-serif" : "",
              s.title
            )}
          >
            {title.title}
          </TitleTag>
          {size !== "sm" && (
            <p className="truncate text-xs text-[oklch(0.92_0.01_85/0.72)]">
              {title.author}
              {title.artist && title.artist !== title.author ? ` · 그림 ${title.artist}` : ""}
            </p>
          )}
        </div>
      )}

      {/* 19금 성인 인증 게이트 — 실제 표지 있을 때만 연령 확인 버튼(타이포 표지는 가릴 게 없어 표시만) */}
      {title.ageRating === "19" && (
        <AdultOverlay compact={size === "sm"} hasCover={hasRenderableCover} />
      )}
    </div>
  );
}
