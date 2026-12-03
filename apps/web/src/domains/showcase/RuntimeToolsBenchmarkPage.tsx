/**
 * 성능·오프라인·멀티기기·로컬 GPU 런타임 8종 상호 비교 페이지 (`/about/technology/runtime-benchmarks`).
 */

import type { ReactElement } from "react";

import {
  DomainPeerBenchmarkDeck,
  RUNTIME_BENCHMARK_DATASET,
  type DomainBenchmarkLocale,
} from "@/domains/marketing/public/domain-peer-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface RuntimeToolsBenchmarkPageProps {
  readonly localeOverride?: DomainBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "성능·오프라인·멀티기기·로컬 GPU 런타임 8종 상호 비교 — ToonStudio",
    metaDescription:
      "CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita, ibisPaint를 무설치·오프라인 보존·WASM64/WebGPU·멀티기기·로컬 GPU 8개 축으로 비교합니다.",
  },
  en: {
    docTitle: "8 Runtime Performance, Offline, Multi-Device & Local GPU Benchmarks — ToonStudio",
    metaDescription:
      "Compare CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita and ibisPaint side by side across 8 runtime, offline and local GPU axes.",
  },
} as const;

export function RuntimeToolsBenchmarkPage(props: RuntimeToolsBenchmarkPageProps = {}): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: DomainBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="runtime-tools-benchmark-page" lang={props.localeOverride}>
        <DomainPeerBenchmarkDeck
          dataset={RUNTIME_BENCHMARK_DATASET}
          locale={locale}
          currentPath="/about/technology/runtime-benchmarks"
        />
      </div>
    </PageShell>
  );
}
