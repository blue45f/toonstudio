import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadMarketToolsBenchmarkCsv } from "./market-tools-benchmark-csv";

import {
  DomainPeerBenchmarkDeck,
  MARKET_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface MarketToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·3D 소재 마켓플레이스 8종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab, Poly Haven을 웹툰 배경 깊이·라이선스·원클릭 삽입 8대 축으로 상호 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "마켓 비교 CSV",
  },
  en: {
    docTitle: "8 Webtoon & 3D Asset Marketplaces Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab and Poly Haven side by side across 8 catalog and licensing axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export market CSV",
  },
} as const;

export function MarketToolsBenchmarkPage(
  props: MarketToolsBenchmarkPageProps = {},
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
      <div data-testid="market-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="market-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="market-benchmark-export-csv"
            onClick={() => downloadMarketToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={MARKET_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/market-benchmarks"
        />
      </div>
    </PageShell>
  );
}
