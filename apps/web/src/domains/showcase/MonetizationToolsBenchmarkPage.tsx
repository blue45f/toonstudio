import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadMonetizationToolsBenchmarkCsv } from "./monetization-tools-benchmark-csv";

import { MONETIZATION_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface MonetizationToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "창작자 수익화·수수료·IP 딜룸·팬덤 생태계 8종 상호 비교 — ToonStudio",
    metaDescription:
      "Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH, Webtoon Canvas를 수수료 투명성·멤버십·소재 직판·IP 딜룸·트래픽 8개 축으로 비교합니다.",
  },
  en: {
    docTitle: "8 Creator Monetization, Fees, IP Dealroom & Fandom Benchmarks — ToonStudio",
    metaDescription:
      "Compare Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH and Webtoon Canvas side by side across 8 creator monetization and IP axes.",
  },
} as const;

export function MonetizationToolsBenchmarkPage({ localeOverride }: MonetizationToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="monetization-tools-benchmark-page"
      dataset={MONETIZATION_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadMonetizationToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
