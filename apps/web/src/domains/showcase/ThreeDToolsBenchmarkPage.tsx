import { Check, Copy, Download } from "lucide-react";
import { useState, type ReactElement } from "react";

import { downloadThreeDToolsBenchmarkCsv } from "./three-d-tools-benchmark-csv";

import {
  ThreeDCompetitorBenchmarkDeck,
  type ThreeDBenchmarkLocale,
} from "@/domains/marketing/public/three-d-competitor-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface ThreeDToolsBenchmarkPageProps {
  readonly localeOverride?: ThreeDBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·창작 3D 보조 서비스 19종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Tooning Plus, Clip Studio Paint 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll, Blender 5.x, Tripo, Meshy 등 19개 3D 서비스를 10대 축으로 상호 비교합니다.",
    copyLink: "비교 주소 복사",
    copied: "주소 복사됨",
    exportCsv: "3D 비교 CSV",
  },
  en: {
    docTitle: "19 Webtoon & Creative 3D Assist Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare 19 real 3D tools side by side — Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll, Blender 5.x, Tripo and Meshy across 10 axes.",
    copyLink: "Copy page link",
    copied: "Link copied",
    exportCsv: "Export 3D CSV",
  },
} as const;

export function ThreeDToolsBenchmarkPage(
  props: ThreeDToolsBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: ThreeDBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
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
      <div data-testid="three-d-tools-benchmark-page" lang={props.localeOverride}>
        <div className="mb-3 flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            data-testid="threed-benchmark-copy-link"
            onClick={() => void copyPageLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? meta.copied : meta.copyLink}
          </button>
          <button
            type="button"
            data-testid="threed-benchmark-export-csv"
            onClick={() => downloadThreeDToolsBenchmarkCsv(locale)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={14} aria-hidden="true" />
            {meta.exportCsv}
          </button>
        </div>
        <ThreeDCompetitorBenchmarkDeck
          locale={locale}
          currentPath="/about/technology/3d-benchmarks"
        />
      </div>
    </PageShell>
  );
}
