import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadRuntimeToolsBenchmarkCsv } from "./runtime-tools-benchmark-csv";

import { RUNTIME_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface RuntimeToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "성능·오프라인·멀티기기·로컬 GPU 런타임 8종 상호 비교 — ToonStudio",
    metaDescription:
      "CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita, ibisPaint를 무설치·오프라인 보존·WASM64/WebGPU·멀티기기·로컬 GPU 8개 축으로 비교합니다.",
  },
  en: {
    docTitle: "8 Runtime Performance, Offline, Multi-Device & Local GPU Benchmarks — ToonStudio",
    metaDescription:
      "Compare CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita and ibisPaint side by side across 8 runtime, offline and local GPU axes.",
  },
} as const;

export function RuntimeToolsBenchmarkPage({ localeOverride }: RuntimeToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="runtime-tools-benchmark-page"
      dataset={RUNTIME_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadRuntimeToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
