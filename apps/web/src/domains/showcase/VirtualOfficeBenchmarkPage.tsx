/**
 * 가상 오피스·공간 협업 서비스 6종 상호 비교 벤치마크 페이지 (`/about/technology/virtual-office-benchmarks`).
 */

import type { ReactElement } from "react";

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
  },
  en: {
    docTitle: "6 Virtual Office & Spatial Collaboration Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Gather, ZEP, SoWork, Discord / Huddle and FigJam / Miro side by side across 8 spatial presence, voice and whiteboard axes.",
  },
} as const;

export function VirtualOfficeBenchmarkPage(
  props: VirtualOfficeBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="virtual-office-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={VIRTUAL_OFFICE_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/virtual-office-benchmarks"
        />
      </div>
    </PageShell>
  );
}
