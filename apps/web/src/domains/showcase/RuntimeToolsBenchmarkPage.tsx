import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadRuntimeToolsBenchmarkCsv } from "./runtime-tools-benchmark-csv";

import {
  DomainPeerBenchmarkDeck,
  RUNTIME_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface RuntimeToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "성능·오프라인·멀티기기·로컬 GPU 런타임 8종 상호 비교 — ToonStudio",
    metaDescription:
      "CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita, ibisPaint를 무설치·오프라인 보존·WASM64/WebGPU·멀티기기·로컬 GPU 8개 축으로 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "런타임 비교 CSV",
  },
  en: {
    docTitle: "8 Runtime Performance, Offline, Multi-Device & Local GPU Benchmarks — ToonStudio",
    metaDescription:
      "Compare CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita and ibisPaint side by side across 8 runtime, offline and local GPU axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export runtime CSV",
  },
} as const;

export function RuntimeToolsBenchmarkPage(props: RuntimeToolsBenchmarkPageProps = {}): ReactElement {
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
      <div data-testid="runtime-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="runtime-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="runtime-benchmark-export-csv"
            onClick={() => downloadRuntimeToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={RUNTIME_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/runtime-benchmarks"
        />
      </div>
    </PageShell>
  );
}
