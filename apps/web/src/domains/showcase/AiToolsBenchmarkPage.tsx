import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadAiToolsBenchmarkCsv } from "./ai-tools-benchmark-csv";

import { AI_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface AiToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·창작 AI 보조·생성 서비스 8종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Tooning Plus AI, Gentoon, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet, Tripo / Meshy를 8개 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "8 Webtoon & Creative AI Assist Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Tooning Plus AI, Gentoon, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet and Tripo / Meshy side by side across 8 axes.",
  },
} as const;

export function AiToolsBenchmarkPage({ localeOverride }: AiToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="ai-tools-benchmark-page"
      dataset={AI_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadAiToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
