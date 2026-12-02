/**
 * 식자·말풍선·SFX·다국어 현지화 도구 8종 상호 비교 벤치마크 페이지 (`/about/technology/lettering-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  DomainPeerBenchmarkDeck,
  LETTERING_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface LetteringToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "식자·말풍선·SFX·다국어 현지화 도구 8종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Clip Studio Paint, Photoshop, InDesign, Canva, Affinity Designer, MediBang, Procreate를 말풍선·금칙·SFX·다국어 리플로 8개 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "8 Lettering, Balloon, SFX & Localization Tools Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare Clip Studio Paint, Photoshop, InDesign, Canva, Affinity Designer, MediBang and Procreate side by side across 8 comic lettering and localization axes.",
  },
} as const;

export function LetteringToolsBenchmarkPage(props: LetteringToolsBenchmarkPageProps = {}): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="lettering-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={LETTERING_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/lettering-benchmarks"
        />
      </div>
    </PageShell>
  );
}
