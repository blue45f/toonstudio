import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadStoryToolsBenchmarkCsv } from "./story-tools-benchmark-csv";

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
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "스토리 비교 CSV",
  },
  en: {
    docTitle: "9 Story Planning, World Bible & Storyboard Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Plottr, Campfire Writing, World Anvil, NovelCrafter, Scrivener, Obsidian, Boords and Tooning side by side across 8 story and webtoon pacing axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export story CSV",
  },
} as const;

export function StoryToolsBenchmarkPage(props: StoryToolsBenchmarkPageProps = {}): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];
  const [copied, setCopied] = useState(false);

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  const copyPageLink = async () => {
    await navigator.clipboard?.writeText(`${window.location.origin}${window.location.pathname}${window.location.search}`);
    setCopied(true);
  };

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="story-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="story-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="story-benchmark-export-csv"
            onClick={() => downloadStoryToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={STORY_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/story-benchmarks"
        />
      </div>
    </PageShell>
  );
}
