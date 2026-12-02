import { ChevronDown } from "lucide-react";

import { AboutSectionNav } from "../AboutSectionNav";
import { DocumentToneSurface } from "../document-tone-surface";
import { EngineeringTechNav } from "./EngineeringStoryUi";

import { StudioInfraArchitecturePage } from "@/domains/creator/public/studio-zero-overage-infra";
import { Container } from "@/shared/components/section";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringInfrastructureBlueprintPage", ko, en);

/**
 * `/about/technology/infrastructure` 정본 기술 자료 페이지.
 * 기존 기술 자료 허브의 소개 메뉴·기술 문서 메뉴를 유지하면서 시각적 분산 인프라 구성도를 제공한다.
 */
export function EngineeringInfrastructureBlueprintPage() {
  useBilingualI18nRevision();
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
          </div>
          <StudioInfraArchitecturePage embedded />
        </Container>
      </div>
    </DocumentToneSurface>
  );
}
