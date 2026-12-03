/**
 * 출판 프리플라이트·자동 슬라이싱·Rights BOM 저작권 검수 7종 비교 페이지 (`/about/technology/publish-benchmarks`).
 */

import type { ReactElement } from "react";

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
  },
  en: {
    docTitle: "7 Publishing Preflight, Auto-Slicing & Rights BOM Tools Benchmark — ToonStudio",
    metaDescription:
      "Compare Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, Platform Uploaders, C2PA Content Credentials and Notion QA across 8 delivery and rights axes.",
  },
} as const;

export function PublishToolsBenchmarkPage(props: PublishToolsBenchmarkPageProps = {}): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="publish-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={PUBLISH_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/publish-benchmarks"
        />
      </div>
    </PageShell>
  );
}
