import type { ReactElement } from "react";

import {
  DomainPeerBenchmarkDeck,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface PeerBenchmarkPageProps {
  readonly testId: string;
  readonly dataset: DomainBenchmarkDataset;
  readonly meta: Readonly<Record<DomainBenchmarkLocale, { readonly docTitle: string; readonly metaDescription: string }>>;
  readonly downloadCsv: (locale: DomainBenchmarkLocale) => void;
  readonly localeOverride?: DomainBenchmarkLocale | undefined;
}

/** 서비스 비교 쪽들이 함께 쓰는 껍데기. 쪽마다 자료와 문서 제목만 다르다. */
export function PeerBenchmarkPage({ testId, dataset, meta, downloadCsv, localeOverride }: PeerBenchmarkPageProps): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = localeOverride ?? (storeLang === "en" ? "en" : "ko");
  useDocumentTitle(meta[locale].docTitle);
  useMetaDescription(meta[locale].metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid={testId} lang={localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={dataset}
          locale={locale}
          currentPath={dataset.path}
          onExportCsv={() => downloadCsv(locale)}
        />
      </div>
    </PageShell>
  );
}
