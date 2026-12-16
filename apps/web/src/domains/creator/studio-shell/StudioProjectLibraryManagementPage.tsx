import { Container } from "@/shared/components/section";

import { StudioProjectLibraryManagementContent } from "./StudioProjectLibraryManagementContent";
import { StudioProjectLibraryManagementDialogs } from "./StudioProjectLibraryManagementDialogs";
import { StudioProjectLibraryManagementHeader } from "./StudioProjectLibraryManagementHeader";
import { useStudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

import "./studio-visual-identity.css";
import "./studio-visual-identity-shell.css";
import "./studio-illustrated-project-surfaces.css";
import "./studio-project-library-mobile-first.css";
import "./studio-project-library-vivid.css";
import "./studio-project-library-visual.css";

/**
 * 내 작업(/studio). 실제 최근 원고와 작품 목록을 먼저 보여 준다.
 * 통합 검색은 상단에서, 보관함·휴지통은 목록 도구에서, 제작 안내는 목록 뒤 서랍에서 연다.
 */
export function StudioProjectLibraryManagementPage() {
  const controller = useStudioProjectLibraryManagementController();
  return (
    <div data-studio-illustrated-surface="library" data-studio-library-vivid="true" data-route-ready="studio-project-library" className="studio-visual-identity-page min-h-[calc(100dvh-4rem)] min-w-0 bg-canvas">
      <Container size="wide" className="min-w-0 py-4 sm:py-7">
        <StudioProjectLibraryManagementHeader controller={controller} />
        <StudioProjectLibraryManagementContent controller={controller} />
      </Container>
      <StudioProjectLibraryManagementDialogs controller={controller} />
    </div>
  );
}
