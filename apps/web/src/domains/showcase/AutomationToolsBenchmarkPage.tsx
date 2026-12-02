/**
 * 제작자 자동화·원클릭 파이프라인·오토파일럿 7종 상호 비교 페이지 (`/about/technology/automation-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  AUTOMATION_BENCHMARK_DATASET,
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface AutomationToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "제작자 자동화·원클릭 파이프라인·오토파일럿 7종 상호 비교 — ToonStudio",
    metaDescription:
      "Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero, Clip Studio Auto Action을 콘티·3D 매크로·자동 밑색·식자·슬라이싱 8개 축으로 비교합니다.",
  },
  en: {
    docTitle: "7 Creator Automation & One-Click Pipeline Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero and Clip Studio Auto Action across 8 webtoon automation axes.",
  },
} as const;

export function AutomationToolsBenchmarkPage(
  props: AutomationToolsBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="automation-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={AUTOMATION_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/automation-benchmarks"
        />
      </div>
    </PageShell>
  );
}
