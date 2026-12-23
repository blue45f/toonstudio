import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadThreeDToolsBenchmarkCsv } from "./three-d-tools-benchmark-csv";

import type { DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";
import { THREE_D_BENCHMARK_DATASET } from "@/domains/marketing/public/three-d-competitor-benchmark";

export interface ThreeDToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·창작 3D 보조 서비스 19종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Tooning Plus, Clip Studio Paint 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll, Blender 5.x, Tripo, Meshy 등 19개 3D 서비스를 10대 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "19 Webtoon & Creative 3D Assist Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare 19 real 3D tools side by side — Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll, Blender 5.x, Tripo and Meshy across 10 axes.",
  },
} as const;

export function ThreeDToolsBenchmarkPage({ localeOverride }: ThreeDToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="three-d-tools-benchmark-page"
      dataset={THREE_D_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadThreeDToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
