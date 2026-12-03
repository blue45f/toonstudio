import { Compass } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { DiscoveryWorkspaceNav } from "@/shared/components/discovery-workspace-nav";
import { RecommendView } from "@/shared/components/recommend-view";
import { Container } from "@/shared/components/section";
import { parseCatalogDiscoveryState } from "@/shared/lib/catalog-discovery-state";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useEngagement } from "@/domains/engagement/public/engagement-store";


export function RecommendPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("RecommendPage");
  const [searchParams] = useSearchParams();
  const state = parseCatalogDiscoveryState(searchParams);
  const savedTaste = useEngagement((engagement) => engagement.tastePreferences);
  const initialGenres = state.tasteGenres.length
    ? [...state.tasteGenres]
    : state.filters.genres.length
      ? [...state.filters.genres]
      : [...(savedTaste?.genres ?? [])];

  return (
    <Container size="wide" className="py-6 sm:py-10">
      <SitePageHeader
        className="mb-6 sm:mb-8"
        icon={Compass}
        eyebrow={bt("맞춤 추천", "For you")}
        title={bt("오늘 뭐 볼까", "What to read today")}
        description={bt("취향을 고르면 바로 추천이 나와요. 평가를 남길수록 추천이 내 취향에 가까워져요.", "Pick what you like and recommendations appear right away. The more you rate, the closer they get.")}
      />

      <SiteContextualSubNav pathnameOverride="/recommend" className="mb-5" />
      <DiscoveryWorkspaceNav current="recommend" className="mb-8" />
      <RecommendView initialGenres={initialGenres} tastePreferences={savedTaste} />
    </Container>
  );
}
