import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";

/**
 * 경로 정리(단순화·부드럽게)와 도형 결합 명령 본문의 지연 경계.
 * 인스펙터에서 그 명령을 실행하거나 해당 구역을 가리키거나 포커스할 때만 받는다.
 * 실패한 요청은 캐시에서 지워지므로 같은 버튼을 다시 누르면 다시 받는다.
 */
const loader = createStudioIntentLazyLoader(() => import("../studio-page-vector-ops"));
export const loadStudioPageVectorOps = loader.load;
export const preloadStudioPageVectorOps = loader.preload;
