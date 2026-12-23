import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadAutomationToolsBenchmarkCsv } from "./automation-tools-benchmark-csv";

import { AUTOMATION_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface AutomationToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "제작자 자동화·원클릭 파이프라인·오토파일럿 7종 상호 비교 — ToonStudio",
    metaDescription:
      "Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero, Clip Studio Auto Action을 콘티·3D 매크로·자동 밑색·식자·슬라이싱 8개 축으로 비교합니다.",
  },
  en: {
    docTitle: "7 Creator Automation & One-Click Pipeline Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero and Clip Studio Auto Action across 8 webtoon automation axes.",
  },
} as const;

export function AutomationToolsBenchmarkPage({ localeOverride }: AutomationToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="automation-tools-benchmark-page"
      dataset={AUTOMATION_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadAutomationToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
