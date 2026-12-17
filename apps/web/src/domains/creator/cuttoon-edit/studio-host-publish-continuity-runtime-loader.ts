import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";

// 연속성 점검·제작 인사이트·게시 패키지 계산은 세 창 중 하나를 열 때 불러오고,
// 그 창을 여는 버튼의 hover·focus·터치에서만 미리 받아 둔다.
const loader = createStudioIntentLazyLoader(() => import("./studio-host-publish-continuity-runtime"));
export const loadStudioHostPublishContinuityRuntime = loader.load;
export const preloadStudioHostPublishContinuityRuntime = loader.preload;
