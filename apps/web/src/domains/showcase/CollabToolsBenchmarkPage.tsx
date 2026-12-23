import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadCollabToolsBenchmarkCsv } from "./collab-tools-benchmark-csv";

import { COLLAB_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface CollabToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·콘텐츠 실시간 협업·리뷰 서비스 6종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Creco(크레코), Figma, Frame.io, ShotGrid / Kitsu, Google Drive를 웹툰 분업·핀 검수·버전 관리 8대 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "6 Webtoon & Content Collaboration Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Creco, Figma, Frame.io, ShotGrid / Kitsu and Google Drive side by side across 8 webtoon production and review axes.",
  },
} as const;

export function CollabToolsBenchmarkPage({ localeOverride }: CollabToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="collab-tools-benchmark-page"
      dataset={COLLAB_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadCollabToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
