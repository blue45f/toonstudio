/**
 * 소재·에셋 마켓플레이스 8종 상호 비교 벤치마크 페이지 (`/about/technology/market-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  DomainPeerBenchmarkDeck,
  MARKET_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface MarketToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·3D 소재 마켓플레이스 8종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab, Poly Haven을 웹툰 배경 깊이·라이선스·원클릭 삽입 8대 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "8 Webtoon & 3D Asset Marketplaces Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab and Poly Haven side by side across 8 catalog and licensing axes.",
  },
} as const;

export function MarketToolsBenchmarkPage(
  props: MarketToolsBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="market-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={MARKET_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/market-benchmarks"
        />
      </div>
    </PageShell>
  );
}
