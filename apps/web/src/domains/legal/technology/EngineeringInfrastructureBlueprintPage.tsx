import { AboutSectionNav } from "../AboutSectionNav";
import { DocumentToneSurface } from "../document-tone-surface";
import { EngineeringTechNav } from "./EngineeringStoryUi";

import { StudioInfraArchitecturePage } from "@/domains/creator/public/studio-zero-overage-infra";
import { Container } from "@/shared/components/section";

/**
 * `/about/technology/infrastructure` 정본 기술 자료 페이지.
 * 기존 기술 자료 허브의 소개 메뉴·기술 문서 메뉴를 유지하면서 시각적 분산 인프라 구성도를 제공한다.
 */
export function EngineeringInfrastructureBlueprintPage() {
  return (
    <DocumentToneSurface kind="explanation">
      <div className="bg-canvas pb-16 pt-6 sm:pt-8">
        <Container size="wide" className="grid gap-6">
          <div className="grid gap-3 print:hidden">
            <AboutSectionNav />
            <EngineeringTechNav />
          </div>
          <StudioInfraArchitecturePage embedded />
        </Container>
      </div>
    </DocumentToneSurface>
  );
}
