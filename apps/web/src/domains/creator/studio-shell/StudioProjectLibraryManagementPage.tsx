import { Container } from "@/shared/components/section";

import { StudioProjectLibraryManagementContent } from "./StudioProjectLibraryManagementContent";
import { StudioProjectLibraryManagementDialogs } from "./StudioProjectLibraryManagementDialogs";
import { StudioProjectLibraryManagementHeader } from "./StudioProjectLibraryManagementHeader";
import { useStudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

import "./studio-visual-identity.css";
import "./studio-visual-identity-v2.css";
import "./studio-illustrated-project-surfaces.css";
import "./studio-project-library-mobile-first.css";
import "./studio-project-library-vivid.css";

/**
 * 내 작업(/studio). 첫 화면은 '바로 그리기'(또는 가장 최근 작품 이어서 작업)와 작품 카드만 둔다.
 * 시작 안내는 첫 작품 블록의 '실습 과정으로 배우기' 링크(/learn/studio)가, 작업 방식 설정은
 * 설정의 '내 직군 · 작업환경'(/settings/role)이 맡는다.
 */
export function StudioProjectLibraryManagementPage() {
  const controller = useStudioProjectLibraryManagementController();
  return (
    <div data-studio-illustrated-surface="library" data-studio-library-vivid="true" data-route-ready="studio-project-library" className="studio-visual-identity-page min-h-[calc(100vh-4rem)] min-w-0 bg-canvas">
      <Container size="wide" className="min-w-0 py-3 sm:py-11">
        <StudioProjectLibraryManagementHeader controller={controller} />
        <StudioProjectLibraryManagementContent controller={controller} />
      </Container>
      <StudioProjectLibraryManagementDialogs controller={controller} />
    </div>
  );
}
