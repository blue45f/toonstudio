import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadMarketToolsBenchmarkCsv } from "./market-tools-benchmark-csv";

import { MARKET_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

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

export function MarketToolsBenchmarkPage({ localeOverride }: MarketToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="market-tools-benchmark-page"
      dataset={MARKET_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadMarketToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
