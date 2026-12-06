import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadVirtualOfficeBenchmarkCsv } from "./virtual-office-benchmark-csv";

import {
  DomainPeerBenchmarkDeck,
  VIRTUAL_OFFICE_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface VirtualOfficeBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "가상 오피스·공간 협업 서비스 6종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Gather, ZEP, SoWork, Discord / Huddle, FigJam / Miro를 공간 존재감·근접 오디오·화이트보드·작업실 연결 8대 축으로 상호 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "가상오피스 비교 CSV",
  },
  en: {
    docTitle: "6 Virtual Office & Spatial Collaboration Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Gather, ZEP, SoWork, Discord / Huddle and FigJam / Miro side by side across 8 spatial presence, voice and whiteboard axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export virtual office CSV",
  },
} as const;

export function VirtualOfficeBenchmarkPage(
  props: VirtualOfficeBenchmarkPageProps = {},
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
      <div data-testid="virtual-office-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="virtual-office-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="virtual-office-benchmark-export-csv"
            onClick={() => downloadVirtualOfficeBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={VIRTUAL_OFFICE_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/virtual-office-benchmarks"
        />
      </div>
    </PageShell>
  );
}
