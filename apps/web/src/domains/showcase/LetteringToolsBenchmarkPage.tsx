import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadLetteringToolsBenchmarkCsv } from "./lettering-tools-benchmark-csv";

import { LETTERING_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface LetteringToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "식자·말풍선·SFX·다국어 현지화 도구 8종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Clip Studio Paint, Photoshop, InDesign, Canva, Affinity Designer, MediBang, Procreate를 말풍선·금칙·SFX·다국어 리플로 8개 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "8 Lettering, Balloon, SFX & Localization Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Clip Studio Paint, Photoshop, InDesign, Canva, Affinity Designer, MediBang and Procreate side by side across 8 comic lettering and localization axes.",
  },
} as const;

export function LetteringToolsBenchmarkPage({ localeOverride }: LetteringToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="lettering-tools-benchmark-page"
      dataset={LETTERING_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadLetteringToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
