import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadPublishToolsBenchmarkCsv } from "./publish-tools-benchmark-csv";

import { PUBLISH_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface PublishToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "출판 프리플라이트·자동 슬라이싱·Rights BOM 검수 7종 비교 — ToonStudio",
    metaDescription:
      "Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, 연재 플랫폼 콘솔, C2PA Content Credentials, Notion QA를 출고·권리 8개 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "7 Publishing Preflight, Auto-Slicing & Rights BOM Tools Benchmark — ToonStudio",
    metaDescription:
      "Compare Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, Platform Uploaders, C2PA Content Credentials and Notion QA across 8 delivery and rights axes.",
  },
} as const;

export function PublishToolsBenchmarkPage({ localeOverride }: PublishToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="publish-tools-benchmark-page"
      dataset={PUBLISH_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadPublishToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
