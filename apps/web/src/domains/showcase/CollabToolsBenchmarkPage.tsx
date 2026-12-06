import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadCollabToolsBenchmarkCsv } from "./collab-tools-benchmark-csv";

import {
  COLLAB_BENCHMARK_DATASET,
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface CollabToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·콘텐츠 실시간 협업·리뷰 서비스 7종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Creco(크레코), Figma, Frame.io, Notion / Plotr, ShotGrid / Kitsu, Google Drive를 웹툰 분업·핀 검수·버전 관리 8대 축으로 상호 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "협업 비교 CSV",
  },
  en: {
    docTitle: "7 Webtoon & Content Collaboration Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Creco, Figma, Frame.io, Notion / Plotr, ShotGrid / Kitsu and Google Drive side by side across 8 webtoon production and review axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export collab CSV",
  },
} as const;

export function CollabToolsBenchmarkPage(
  props: CollabToolsBenchmarkPageProps = {},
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
      <div data-testid="collab-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="collab-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="collab-benchmark-export-csv"
            onClick={() => downloadCollabToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <DomainPeerBenchmarkDeck
          dataset={COLLAB_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/collab-benchmarks"
        />
      </div>
    </PageShell>
  );
}
