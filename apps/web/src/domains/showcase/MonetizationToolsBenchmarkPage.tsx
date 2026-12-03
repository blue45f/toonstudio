/**
 * 창작자 수익화·수수료·IP 딜룸·팬덤 생태계 8종 상호 비교 페이지 (`/about/technology/monetization-benchmarks`).
 */

import type { ReactElement } from "react";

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
  },
  en: {
    docTitle: "8 Creator Monetization, Fees, IP Dealroom & Fandom Benchmarks — ToonStudio",
    metaDescription:
      "Compare Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH and Webtoon Canvas side by side across 8 creator monetization and IP axes.",
  },
} as const;

export function MonetizationToolsBenchmarkPage(
  props: MonetizationToolsBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="monetization-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={MONETIZATION_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/monetization-benchmarks"
        />
      </div>
    </PageShell>
  );
}
