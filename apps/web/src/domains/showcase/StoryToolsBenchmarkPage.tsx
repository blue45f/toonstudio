/**
 * 스토리 기획·세계관 바이블·콘티 서비스 9종 상호 비교 벤치마크 페이지 (`/about/technology/story-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  DomainPeerBenchmarkDeck,
  STORY_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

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

export function StoryToolsBenchmarkPage(props: StoryToolsBenchmarkPageProps = {}): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="story-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={STORY_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/story-benchmarks"
        />
      </div>
    </PageShell>
  );
}
