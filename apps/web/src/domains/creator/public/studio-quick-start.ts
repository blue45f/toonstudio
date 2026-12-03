/**
 * 홈·로그인 화면 등 다른 도메인이 "바로 그리기"를 탭 한 번에 캔버스로 잇는 공개 경계.
 * 훅은 가볍고, 작품을 만드는 코드는 누른 순간에만 따로 받는다.
 */
export {
  STUDIO_QUICK_START_UNSAVED_HREF,
  useStudioQuickStartLink,
  type StudioQuickStartLinkState,
} from "../studio-shell/use-studio-quick-start-link";
export type { StudioQuickStartId } from "../studio-shell/studio-quick-start-launch";
