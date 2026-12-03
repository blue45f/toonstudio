/**
 * 실시간 협업·리뷰 서비스 7종 상호 비교 벤치마크 페이지 (`/about/technology/collab-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  COLLAB_BENCHMARK_DATASET,
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface CollabToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·콘텐츠 실시간 협업·리뷰 서비스 7종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Creco(크레코), Figma, Frame.io, Notion / Plotr, ShotGrid / Kitsu, Google Drive를 웹툰 분업·핀 검수·버전 관리 8대 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "7 Webtoon & Content Collaboration Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Creco, Figma, Frame.io, Notion / Plotr, ShotGrid / Kitsu and Google Drive side by side across 8 webtoon production and review axes.",
  },
} as const;

export function CollabToolsBenchmarkPage(
  props: CollabToolsBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="collab-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={COLLAB_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/collab-benchmarks"
        />
      </div>
    </PageShell>
  );
}
