import type { ReactElement } from "react";

import { PeerBenchmarkPage } from "./PeerBenchmarkPage";
import { downloadStoryToolsBenchmarkCsv } from "./story-tools-benchmark-csv";

import { STORY_BENCHMARK_DATASET, type DomainBenchmarkLocale } from "@/domains/marketing/public/domain-peer-benchmark";

export interface StoryToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "스토리 기획·세계관 바이블·콘티 서비스 9종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Plottr, Campfire Writing, World Anvil, NovelCrafter, Scrivener, Obsidian, Boords, Tooning을 타임라인·세계관·개연성·콘티 8개 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "9 Story Planning, World Bible & Storyboard Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Plottr, Campfire Writing, World Anvil, NovelCrafter, Scrivener, Obsidian, Boords and Tooning side by side across 8 story and webtoon pacing axes.",
  },
} as const;

export function StoryToolsBenchmarkPage({ localeOverride }: StoryToolsBenchmarkPageProps = {}): ReactElement {
  return (
    <PeerBenchmarkPage
      testId="story-tools-benchmark-page"
      dataset={STORY_BENCHMARK_DATASET}
      meta={META}
      downloadCsv={downloadStoryToolsBenchmarkCsv}
      localeOverride={localeOverride}
    />
  );
}
