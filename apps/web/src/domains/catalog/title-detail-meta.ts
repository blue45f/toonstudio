import { SITE_URL } from "@toonstudio/core/business";

import { buildPricingTransitionsFromSnapshots } from "@/shared/lib/pricing-transition-timeline";
import { evaluateReaderEcosystemTrustIndex } from "@/shared/lib/reader-trust-ecosystem";
import { computeReviewTrustSummary } from "@/shared/lib/review-trust-engine";
import type { SeedReview, Title } from "@/shared/lib/types";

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

export function buildTitleTrustSignals(title: Title, reviews: readonly SeedReview[]) {
  const reviewTrustSummary = computeReviewTrustSummary(
    reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      createdAt: review.createdAt,
      verifiedReader: review.progress === "완독" || review.progress === "정주행중",
      helpfulCount: review.likes,
    })),
  );
  const readerEcosystemIndex = evaluateReaderEcosystemTrustIndex({
    sealActive: reviewTrustSummary.verifiedCount > 0 || title.availability.some((a) => a.isOriginal === true),
    tenStageVerified: reviewTrustSummary.anomalyFlag === "none" && reviewTrustSummary.totalCount >= 5,
    spoilerShieldEnabled: true,
    triggerTagsDeclared: title.tags.length > 0,
    dyslexiaSafeTypography: true,
    tdmRepHeaderEnforced: true,
    piracyMatchDetected: false,
  });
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
