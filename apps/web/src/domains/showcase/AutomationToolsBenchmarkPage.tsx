import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadAutomationToolsBenchmarkCsv } from "./automation-tools-benchmark-csv";

import {
  AUTOMATION_BENCHMARK_DATASET,
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface AutomationToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "제작자 자동화·원클릭 파이프라인·오토파일럿 7종 상호 비교 — ToonStudio",
    metaDescription:
      "Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero, Clip Studio Auto Action을 콘티·3D 매크로·자동 밑색·식자·슬라이싱 8개 축으로 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "자동화 비교 CSV",
  },
  en: {
    docTitle: "7 Creator Automation & One-Click Pipeline Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero and Clip Studio Auto Action across 8 webtoon automation axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export automation CSV",
  },
} as const;

export function AutomationToolsBenchmarkPage(
  props: AutomationToolsBenchmarkPageProps = {},
): ReactElement {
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
      <div data-testid="automation-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="automation-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="automation-benchmark-export-csv"
            onClick={() => downloadAutomationToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={AUTOMATION_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/automation-benchmarks"
        />
      </div>
    </PageShell>
  );
}
