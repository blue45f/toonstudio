import { SITE_URL } from "@toonstudio/contracts/business";

import { buildPricingTransitionsFromSnapshots } from "@/shared/lib/pricing-transition-timeline";
import { evaluateReaderEcosystemTrustIndex } from "@/shared/lib/reader-trust-ecosystem";
import { computeReviewTrustSummary } from "@/shared/lib/review-trust-engine";
import type { SeedReview, Title } from "@/shared/lib/types";

import type { TitleTrustSeal } from "./use-title-trust-seal";

interface AvailabilityHistoryRecord {
  readonly events: readonly {
    readonly observedAt: string;
    readonly snapshot: {
      readonly status: Title["status"];
      readonly availability: readonly {
        readonly platformId: Title["availability"][number]["platformId"];
        readonly pricing: Title["availability"][number]["pricing"];
        readonly isOriginal?: boolean;
      }[];
    };
  }[];
}

export function buildTitleMetaDescription(title: Title | undefined): string | null {
  if (!title) return null;
  return [
    [title.author, ...(title.genres ?? []).slice(0, 2)].filter(Boolean).join(" · "),
    (title.synopsis ?? "").replace(/\s+/g, " ").trim(),
  ]
    .filter(Boolean)
    .join(" — ");
}

export function buildTitleDetailJsonLd(
  title: Title | undefined,
  canonicalUrl: string,
  shareDescription: string,
): Record<string, unknown> | null {
  if (!title) return null;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": title.type === "webtoon" ? "ComicSeries" : "CreativeWorkSeries",
        "@id": `${canonicalUrl}#work`,
        url: canonicalUrl,
        name: title.title,
        alternateName: title.altTitles,
        description: shareDescription,
        image: title.coverImage,
        creator: {
          "@type": "Person",
          name: title.author,
          url: `${SITE_URL}/author/${encodeURIComponent(title.author)}`,
        },
        contributor: title.artist ? { "@type": "Person", name: title.artist } : undefined,
        genre: title.genres,
        keywords: title.tags.join(", "),
        contentRating: title.ageRating,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "탐색", item: `${SITE_URL}/explore` },
          { "@type": "ListItem", position: 2, name: title.title, item: canonicalUrl },
        ],
      },
    ],
  };
}

/**
 * 작품 상세의 신뢰 신호. 리뷰 신뢰 요약은 리뷰에서만 계산한 리뷰 신호이고, 인증 등급(readerEcosystemIndex)은
 * 운영자가 발급해 유효하고 미인증이 아닌 인증(useTitleTrustSeal)이 있을 때만 만든다. 인증이 없으면 등급도 없다.
 * 리뷰 수·오리지널 여부로 인증을 대신하지 않고, 확인한 적 없는 TDM 헤더 적용·불법유출 감시를 주장하지 않는다.
 */
export function buildTitleTrustSignals(
  title: Title,
  reviews: readonly SeedReview[],
  trustSeal: TitleTrustSeal | null,
) {
  const reviewTrustSummary = computeReviewTrustSummary(
    reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      createdAt: review.createdAt,
      verifiedReader: review.progress === "완독" || review.progress === "정주행중",
      helpfulCount: review.likes,
    })),
  );
  const liveSeal =
    trustSeal &&
    trustSeal.liveStatus.effectiveStatus === "active" &&
    trustSeal.liveStatus.effectiveLevel !== "unverified"
      ? trustSeal
      : null;
  const readerEcosystemIndex = liveSeal
    ? evaluateReaderEcosystemTrustIndex({
        sealActive: true,
        tenStageVerified: liveSeal.liveStatus.effectiveLevel === "verified-10-stage",
        spoilerShieldEnabled: true,
        triggerTagsDeclared: title.tags.length > 0,
        dyslexiaSafeTypography: true,
        // 서버는 운영자가 AI 학습 거부를 밝힌 인증에만 TDM-Reservation: 1을 보낸다.
        tdmRepHeaderEnforced: liveSeal.seal.aiTrainingOptOut === true,
        // 유출 감시 데이터가 없어 감지했다고도, 정상이라고도 말하지 않는다(카드도 이 값을 그리지 않는다).
        piracyMatchDetected: false,
      })
    : null;
  return { reviewTrustSummary, readerEcosystemIndex };
}

export function buildTitlePricingTransitions(
  title: Title,
  availabilityRecord: AvailabilityHistoryRecord | undefined,
) {
  if (!availabilityRecord) return [];
  const urlByPlatform = new Map(title.availability.map((item) => [item.platformId, item.url] as const));
  return buildPricingTransitionsFromSnapshots(
    availabilityRecord.events.map((event) => ({
      observedAt: event.observedAt,
      status: event.snapshot.status,
      availability: event.snapshot.availability.map((entry) => ({
        platformId: entry.platformId,
        pricing: entry.pricing,
        isOriginal: entry.isOriginal,
        url: urlByPlatform.get(entry.platformId),
      })),
    })),
  );
}
