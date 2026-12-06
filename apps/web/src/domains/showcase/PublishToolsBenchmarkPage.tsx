import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadPublishToolsBenchmarkCsv } from "./publish-tools-benchmark-csv";

import {
  DomainPeerBenchmarkDeck,
  PUBLISH_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface PublishToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "출판 프리플라이트·자동 슬라이싱·Rights BOM 검수 7종 비교 — ToonStudio",
    metaDescription:
      "Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, 연재 플랫폼 콘솔, C2PA Content Credentials, Notion QA를 출고·권리 8개 축으로 상호 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "출판 비교 CSV",
  },
  en: {
    docTitle: "7 Publishing Preflight, Auto-Slicing & Rights BOM Tools Benchmark — ToonStudio",
    metaDescription:
      "Compare Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, Platform Uploaders, C2PA Content Credentials and Notion QA across 8 delivery and rights axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export publish CSV",
  },
} as const;

export function PublishToolsBenchmarkPage(props: PublishToolsBenchmarkPageProps = {}): ReactElement {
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
      <div data-testid="publish-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="publish-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="publish-benchmark-export-csv"
            onClick={() => downloadPublishToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={PUBLISH_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/publish-benchmarks"
        />
      </div>
    </PageShell>
  );
}
