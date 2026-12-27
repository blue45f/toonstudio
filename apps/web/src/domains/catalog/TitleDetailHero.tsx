import "./title-detail-purpose-layout.css";

import { ArrowUpRight, BookOpen, Bookmark, BookmarkCheck, Compass, FileText, ListOrdered, MessageSquareText } from "lucide-react";
import { useState, type CSSProperties } from "react";

import type { Title } from "@/shared/lib/types";

import { isPlaceholderAuthorName } from "./local-catalog-fallback";
import { resolveExternalPlatformGuide } from "./title-episode-empty-guide";
import type { TitleTrustSeal } from "./use-title-trust-seal";
import { ReaderTrustSealBadge } from "@/shared/components/ReaderTrustSealBadge";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { TitlePoster } from "@/shared/components/title-poster";
import { GenreSpectrum } from "@/shared/components/ui/spectrum-bar";
import { Stars } from "@/shared/components/ui/stars";
import { isRenderableCoverUrl, proxiedCoverSrc } from "@/shared/lib/cover-proxy";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useExperimentalFeatureSettings } from "@/shared/hooks/use-experimental-feature-settings";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { genreBorder, genreColor, genreTint } from "@/shared/lib/genre-color";
import { PLATFORMS } from "@/shared/lib/platforms";
import { useApp, useHydrated } from "@/shared/lib/store";
import { AGE_LABEL, STATUS_LABEL, TYPE_LABEL } from "@/shared/lib/taxonomy";
import { toast } from "@/shared/lib/toast-store";
import { formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  canUseSafeCoverViewTransition,
  titleCoverTransitionName,
} from "@/shared/navigation/title-cover-transition-name";

const bi = (ko: string, en: string) =>
  translateBilingualValueForActiveLocale("TitleDetailHero", ko, en);

function AuthorNames({ raw }: { raw: string }) {
  const names = (raw ?? "")
    .split(/[,/]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) {
    return <span>{bi("작가 미상", "Author unknown")}</span>;
  }
  return (
    <>
      {names.map((name, index) => (
        <span key={`${name}-${index}`}>
          {index > 0 && ", "}
          {isPlaceholderAuthorName(name) ? (
            <span>{name}</span>
          ) : (
            <Link
              href={`/author/${encodeURIComponent(name)}`}
              className="rounded-sm underline-offset-2 transition-colors hover:text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {name}
            </Link>
          )}
        </span>
      ))}
    </>
  );
}

/** 표지·이름·별점과 읽기 단추 하나. 나머지는 더보기에서 아래 구간으로 잇는다. */
export function TitleDetailHero({
  title,
  reviewAvg,
  reviewCount,
  estimated,
  ratingEstimated = estimated,
  ratingCountEstimated = estimated,
  showAvailability = true,
  firstEpisodeHref,
  trustSeal = null,
}: {
  title: Title;
  reviewAvg: number;
  reviewCount: number;
  estimated: boolean;
  ratingEstimated?: boolean;
  ratingCountEstimated?: boolean;
  showAvailability?: boolean;
  /** 확인된 공개 회차의 내부 안내 경로. 회차가 확인되지 않으면 null이다. */
  firstEpisodeHref: string | null;
  /**
   * 운영자가 발급하고 서명 해시가 맞는 인증만 배지로 보여준다(useTitleTrustSeal). 작품 상세가 한 번 조회해
   * 리뷰 신뢰 카드와 함께 쓴다. 없으면 자리를 비우지 않고 빼 둔다.
   */
  trustSeal?: TitleTrustSeal | null;
}) {
  useBilingualI18nRevision();
  const coverTilt = usePointerTilt<HTMLDivElement>({ maxTilt: 5.5, perspectivePx: 900 });
  const primaryGenre = title.genres[0];
  const coverPigment = primaryGenre ? genreColor(primaryGenre, 0.7) : undefined;
  const coverSoft = primaryGenre ? genreTint(primaryGenre, 0.16) : undefined;
  const coverBorder = primaryGenre ? genreBorder(primaryGenre, 0.45) : undefined;
  const hydrated = useHydrated();
  const labSettings = useExperimentalFeatureSettings();
  const current = useApp((s) => s.reads[title.id]);
  const setRead = useApp((s) => s.setRead);
  const saved = hydrated && current != null && current !== "dropped";
  const externalGuide = resolveExternalPlatformGuide(title.availability, { availabilityVisible: showAvailability });
  const official = externalGuide.primary;
  const officialPlatformName = official ? PLATFORMS[official.platformId]?.name ?? official.platformId : null;
  const backdropCoverSrc = isRenderableCoverUrl(title.coverImage) ? title.coverImage : null;
  const [failedBackdropSrc, setFailedBackdropSrc] = useState<string | null>(null);
  const showBlurredBackdrop = Boolean(
    backdropCoverSrc && title.ageRating !== "19" && failedBackdropSrc !== backdropCoverSrc,
  );
  const episodeGuideLabel = bi("회차 안내 보기", "View episode guide");
  const handleSaveToggle = () => {
    if (current === "want") {
      setRead(title.id, null);
      toast(bi("서재에서 뺐어요", "Removed from your library"), { tone: "default" });
    } else if (current == null || current === "dropped") {
      setRead(title.id, "want");
      toast(bi("서재에 담았어요", "Saved to your library"), { tone: "success" });
    } else {
      toast(bi("이미 서재에 담겨 있어요", "Already in your library"), { tone: "default" });
    }
  };

  return (
    <section aria-label={bi("작품 소개", "About this title")} className="title-detail-hero">
      <div className="title-detail-hero-stage">
        {title.genres.length > 0 ? (
          <GenreSpectrum
            genres={title.genres}
            height={3}
            className="title-detail-spectrum-edge"
          />
        ) : null}
        {showBlurredBackdrop && backdropCoverSrc ? (
          <div aria-hidden="true" className="title-detail-stage-backdrop">
            <img
              src={proxiedCoverSrc(backdropCoverSrc, 160)}
              alt=""
              loading="lazy"
              fetchPriority="low"
              decoding="async"
              onError={() => setFailedBackdropSrc(backdropCoverSrc)}
              className="title-detail-stage-backdrop-img"
            />
            <span className="title-detail-stage-backdrop-scrim" />
          </div>
        ) : null}

        <div
          ref={coverTilt.ref}
          {...coverTilt.handlers}
          data-ink-enter="panel"
          data-testid="title-detail-cover-stage"
          style={{
            "--ink-radius": "12px",
            ...(coverPigment
              ? {
                  "--spectrum-domain-pigment": coverPigment,
                  "--spectrum-domain-pigment-soft": coverSoft,
                  "--spectrum-domain-pigment-border": coverBorder,
                }
              : {}),
            viewTransitionName: canUseSafeCoverViewTransition()
              ? titleCoverTransitionName(title.slug)
              : undefined,
          } as CSSProperties}
          className="title-detail-cover atelier-emblem-stage ink-cover ink-sheen"
        >
          <div className="w-full">
            <TitlePoster title={title} size="hero" priority titleAs="div" hideOverlayText />
          </div>
          <button
            type="button"
            onClick={handleSaveToggle}
            aria-pressed={saved}
            aria-label={saved ? bi("서재에 담김", "In your library") : bi("서재에 담기", "Save to library")}
            className="title-detail-save"
          >
            {saved ? <BookmarkCheck size={20} strokeWidth={2} aria-hidden="true" /> : <Bookmark size={20} strokeWidth={2} aria-hidden="true" />}
          </button>
        </div>

        <div className="title-detail-hero-content">
          <div className="title-detail-identity [overflow-wrap:anywhere]">
            <h1>{title.title}</h1>
            <p className="title-detail-byline">
              <AuthorNames raw={title.author} />
              {title.artist && title.artist !== title.author && !isPlaceholderAuthorName(title.artist) && (
                <> · {bi("그림", "Art")} <AuthorNames raw={title.artist} /></>
              )}
            </p>
            <div className="title-detail-rating tabular-nums">
              {reviewCount > 0 ? (
                <>
                  <Stars value={reviewAvg} size="lg" />
                  <strong>{reviewAvg.toFixed(1)}</strong>
                  {ratingEstimated ? <span aria-hidden="true">{bi("추정", "est.")}</span> : null}
                  <span className="sr-only">
                    {ratingCountEstimated
                      ? formatI18nTemplate(bi("약 {v0}개 평가 (추정)", "≈ {v0} ratings (est.)"), { v0: formatCount(reviewCount) })
                      : formatI18nTemplate(bi("{v0}개의 평가", "{v0} ratings"), { v0: formatCount(reviewCount) })}
                  </span>
                </>
              ) : (
                <span>{bi("첫 리뷰 대기 중", "Awaiting first review")}</span>
              )}
            </div>
            <div className="title-detail-badges">
              <span>{bi(TYPE_LABEL[title.type], title.type === "webtoon" ? "Webtoon" : "Web novel")}</span>
              <span>
                {bi(
                  STATUS_LABEL[title.status],
                  title.status === "ongoing" ? "Ongoing" : title.status === "completed" ? "Completed" : "On hiatus",
                )}
              </span>
              <span>{bi(AGE_LABEL[title.ageRating], title.ageRating === "all" ? "All ages" : `${title.ageRating}+`)}</span>
            </div>
            {title.genres.length > 0 ? (
              <p data-testid="title-detail-hero-genres" className="title-detail-genres">
                {title.genres.slice(0, 2).map((genre) => <span key={genre}>{genre}</span>)}
              </p>
            ) : null}
            {trustSeal ? (
              <ReaderTrustSealBadge seal={trustSeal.seal} liveStatus={trustSeal.liveStatus} compact />
            ) : null}
          </div>

          <div className="title-detail-actions">
            {official && (
              <a
                data-testid="title-official-read-link"
                href={official.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={formatI18nTemplate(bi("{v0}에서 보기 (새 탭)", "Read on {v0} (new tab)"), { v0: officialPlatformName ?? "" })}
                className="title-detail-action title-detail-action-primary min-h-12 [min-block-size:3rem]!"
              >
                <BookOpen size={17} strokeWidth={1.5} aria-hidden="true" />
                {formatI18nTemplate(bi("{v0}에서 보기", "Read on {v0}"), { v0: officialPlatformName ?? "" })}
                <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
              </a>
            )}
            {firstEpisodeHref && !official && (
              <Link
                href={firstEpisodeHref}
                viewTransition={labSettings.viewTransitions}
                className="title-detail-action title-detail-action-primary min-h-12 [min-block-size:3rem]!"
              >
                {episodeGuideLabel}
              </Link>
            )}
            <MoreMenu
              label={bi("더보기", "More")}
              className="title-detail-more"
              items={[
                ...(firstEpisodeHref && official ? [{ id: "guide", label: episodeGuideLabel, icon: BookOpen, to: firstEpisodeHref }] : []),
                { id: "episodes", label: bi("회차", "Episodes"), icon: ListOrdered, href: "#title-episodes-anchor" },
                { id: "about", label: bi("작품 소개", "About"), icon: FileText, href: "#title-introduction" },
                { id: "reviews", label: bi("리뷰", "Reviews"), icon: MessageSquareText, href: "#title-reviews" },
                { id: "tools", label: bi("감상처·기록·창작", "Platforms, records, create"), icon: Compass, href: "#title-detail-secondary-tools" },
              ]}
            />
          </div>

          {showAvailability && !official && (
            <p className="title-detail-reading-note">
              {bi("공식 감상 링크가 아직 연결되지 않았어요. 아래 감상 플랫폼 안내를 확인해 주세요.", "An official reading link is not connected yet. Check the platform information below.")}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
