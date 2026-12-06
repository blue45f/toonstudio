import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadMonetizationToolsBenchmarkCsv } from "./monetization-tools-benchmark-csv";

import {
  DomainPeerBenchmarkDeck,
  MONETIZATION_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface MonetizationToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "창작자 수익화·수수료·IP 딜룸·팬덤 생태계 8종 상호 비교 — ToonStudio",
    metaDescription:
      "Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH, Webtoon Canvas를 수수료 투명성·멤버십·소재 직판·IP 딜룸·트래픽 8개 축으로 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "수익화 비교 CSV",
  },
  en: {
    docTitle: "8 Creator Monetization, Fees, IP Dealroom & Fandom Benchmarks — ToonStudio",
    metaDescription:
      "Compare Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH and Webtoon Canvas side by side across 8 creator monetization and IP axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export monetization CSV",
  },
} as const;

export function MonetizationToolsBenchmarkPage(
  props: MonetizationToolsBenchmarkPageProps = {},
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
      <div data-testid="monetization-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="monetization-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="monetization-benchmark-export-csv"
            onClick={() => downloadMonetizationToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={MONETIZATION_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/monetization-benchmarks"
        />
      </div>
    </PageShell>
  );
}
