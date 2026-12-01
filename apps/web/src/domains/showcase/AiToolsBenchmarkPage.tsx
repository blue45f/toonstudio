/**
 * AI 보조·생성 서비스 9종 상호 비교 벤치마크 페이지 (`/about/technology/ai-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  AI_BENCHMARK_DATASET,
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface AiToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·창작 AI 보조·생성 서비스 9종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Tooning Plus AI, Gentoon, Plotr AI, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet, Tripo / Meshy를 8개 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "9 Webtoon & Creative AI Assist Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Tooning Plus AI, Gentoon, Plotr AI, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet and Tripo / Meshy side by side across 8 axes.",
  },
} as const;

export function AiToolsBenchmarkPage(props: AiToolsBenchmarkPageProps = {}): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="ai-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={AI_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/ai-benchmarks"
        />
      </div>
    </PageShell>
  );
}
