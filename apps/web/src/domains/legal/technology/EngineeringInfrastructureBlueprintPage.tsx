import { Check, ChevronDown, Copy, Download } from "lucide-react";
import { useState } from "react";

import { AboutSectionNav } from "../AboutSectionNav";
import { DocumentToneSurface } from "../document-tone-surface";
import { downloadEngineeringInfraCatalogCsv } from "./engineering-infra-blueprint-csv";
import { EngineeringTechNav } from "./EngineeringStoryUi";

import { StudioInfraArchitecturePage } from "@/domains/creator/public/studio-zero-overage-infra";
import { Container } from "@/shared/components/section";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringInfrastructureBlueprintPage", ko, en);

/**
 * `/about/technology/infrastructure` 정본 기술 자료 페이지.
 * 기존 기술 자료 허브의 소개 메뉴·기술 문서 메뉴를 유지하면서 시각적 분산 인프라 구성도와 공급자 카탈로그 CSV를 제공한다.
 */
export function EngineeringInfrastructureBlueprintPage() {
  useBilingualI18nRevision();
  const [copied, setCopied] = useState(false);

  const copyBlueprintLink = async () => {
    const href = `${window.location.origin}${window.location.pathname}${window.location.search}${window.location.hash}`;
    await navigator.clipboard?.writeText(href);
    setCopied(true);
  };

  return (
    <DocumentToneSurface kind="explanation">
      <div className="bg-canvas pb-16 pt-6 sm:pt-8">
        <Container size="wide" className="grid gap-6">
          <div className="grid gap-3 print:hidden">
            <AboutSectionNav variant="compact" />
            <div className="hidden md:block">
              <EngineeringTechNav />
            </div>
            <details className="group rounded-2xl border border-line/70 bg-panel/75 md:hidden">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3.5 text-sm font-bold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
                <span>{bi("기술 문서 메뉴", "Engineering documents")}</span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="border-t border-line/60 p-2">
                <EngineeringTechNav className="border-0 bg-transparent shadow-none" />
              </div>
            </details>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-testid="infra-blueprint-copy-link"
                onClick={() => void copyBlueprintLink()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                {copied ? bi("주소 복사됨", "Link copied") : bi("구성도 주소 복사", "Copy blueprint link")}
              </button>
              <button
                type="button"
                data-testid="infra-blueprint-export-csv"
                onClick={() => downloadEngineeringInfraCatalogCsv()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Download size={15} aria-hidden="true" />
                {bi("인프라 공급자 CSV", "Infra catalog CSV")}
              </button>
            </div>
          </div>
          <StudioInfraArchitecturePage embedded />
        </Container>
      </div>
    </DocumentToneSurface>
  );
}
