import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadAiToolsBenchmarkCsv } from "./ai-tools-benchmark-csv";

import {
  AI_BENCHMARK_DATASET,
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface AiToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·창작 AI 보조·생성 서비스 9종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Tooning Plus AI, Gentoon, Plotr AI, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet, Tripo / Meshy를 8개 축으로 상호 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "AI 비교 CSV",
  },
  en: {
    docTitle: "9 Webtoon & Creative AI Assist Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Tooning Plus AI, Gentoon, Plotr AI, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet and Tripo / Meshy side by side across 8 axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export AI CSV",
  },
} as const;

export function AiToolsBenchmarkPage(props: AiToolsBenchmarkPageProps = {}): ReactElement {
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
      <div data-testid="ai-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="ai-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="ai-benchmark-export-csv"
            onClick={() => downloadAiToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={AI_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/ai-benchmarks"
        />
      </div>
    </PageShell>
  );
}
