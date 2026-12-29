import { AdultOverlay } from "./adult-overlay";
import { CoverImage } from "./cover-image";
import { COVER_GRID_SIZES, COVER_HERO_SIZES } from "./cover-image-sizing";
import { SceneCoverArt } from "./scene-cover-art";

import { genreEn } from "@/shared/lib/catalog-names-en";
import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { Title } from "@/shared/lib/types";

import { cx } from "@/shared/lib/cx";

const SIZE = {
  sm: { pad: "p-2.5", title: "text-sm leading-[1.15]", type: "text-xs" },
  md: { pad: "p-3", title: "text-base leading-[1.12]", type: "text-xs" },
  lg: { pad: "p-4", title: "text-xl leading-[1.1]", type: "text-xs" },
  hero: { pad: "p-2 sm:p-3 lg:p-5", title: "text-sm leading-[1.1] sm:text-xl lg:text-3xl", type: "text-xs sm:text-xs lg:text-sm" },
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
  const bt = useBilingual("title-poster");
  const s = SIZE[size];
  const primaryGenre = title.genres?.[0];
  const isNovel = title.type === "webnovel";
  const hasRenderableCover = isRenderableCoverUrl(title.coverImage);
  const showCleanArt = Boolean(hideOverlayText && hasRenderableCover);
  // 글줄 수와 관계없이 제목 뒤만 어둡게 하고 그림 위쪽은 그대로 둔다.
  const caption = cx(
    "absolute inset-x-0 bottom-0 bg-linear-to-t from-scrim/95 via-scrim/75 via-[calc(100%-1.5rem)] to-transparent pt-7! text-on-scrim",
    s.pad,
  );
  const tag = "rounded-md border border-on-scrim/30 bg-scrim/80 px-1.5 py-0.5 font-semibold text-on-scrim";
  const glyphNode = (
    <div data-cover-fallback="true" className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <SceneCoverArt seed={title.id || title.slug || title.title} />
    </div>
  );
  const cleanArtFallback = (
    <div
      data-cover-fallback="true"
      className={cx("absolute inset-0 flex flex-col justify-between", s.pad)}
    >
      {glyphNode}
      <div className={cx("relative flex items-start", rank != null && "justify-end pl-14")}>
        {primaryGenre ? (
          <span data-title-poster-genre={primaryGenre} className={cx(tag, "min-w-0 max-w-full truncate text-xs leading-tight")}>
            {bt(primaryGenre, genreEn(primaryGenre))}
          </span>
        ) : null}
      </div>
      <div className={caption}>
        <span className={cx("line-clamp-3 text-balance font-bold", isNovel && "font-serif", s.title)}>
          {title.title}
        </span>
      </div>
    </div>
  );

  return (
    <div
      className={cx(
        "relative aspect-[3/4] w-full overflow-hidden bg-card",
        !unframed && "rounded-xl border border-line",
        className
      )}
      style={{
        background: buildSafeCoverBackground({ cover: title.cover, genres: title.genres, angleDeg: 145 }),
      }}
    >
      {hasRenderableCover && title.coverImage && (
        <CoverImage
          src={title.coverImage}
          alt=""
          fallback={showCleanArt ? cleanArtFallback : glyphNode}
          priority={priority}
          sizes={sizes ?? (size === "hero" ? COVER_HERO_SIZES : COVER_GRID_SIZES)}
          srcSet={srcSet ?? coverStandardSrcSet(title.coverImage)}
          className="absolute inset-0 size-full object-cover contrast-[1.03] saturate-[1.04]"
        />
      )}

      {!showCleanArt && (
        <>
          {!hasRenderableCover && glyphNode}
          <div className={cx("absolute top-0 flex items-center gap-1.5", rank != null ? "right-0" : "left-0", s.pad)}>
            <span className={cx(tag, "shrink-0 whitespace-nowrap font-display", s.type)}>
              {t(isNovel ? "titleFilter.option.type.webnovel" : "titleFilter.option.type.webtoon")}
            </span>
          </div>
        </>
      )}

      {rank != null && (
        <div
          data-title-poster-rank={rank}
          className={cx(tag, "absolute left-2 top-2 z-[2] py-1 numeral tabular-nums text-2xl leading-none")}
        >
          {rank}
        </div>
      )}

      {!showCleanArt && (
        <div className={cx(caption, "flex flex-col gap-1")}>
          <TitleTag
            className={cx(
              "text-balance line-clamp-3 font-bold",
              isNovel ? "font-serif" : "",
              s.title
            )}
          >
            {title.title}
          </TitleTag>
          {size !== "sm" && (
            <p className="truncate text-xs text-on-scrim">
              {title.author}
              {title.artist && title.artist !== title.author ? ` · ${bt("그림", "Art")} ${title.artist}` : ""}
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
