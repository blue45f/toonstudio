// 첫 화면이 뜬 뒤 한가할 때 하는 일. 첫 묶음에 넣지 않으려고 `main.tsx`가 따로 받는다.
import { initializeCreatorContinuity } from "../shared/lib/creator-continuity-store";
import { getExperimentalFeatureSettingsSnapshot } from "../shared/lib/experimental-feature-settings";
import { registerPretendardFamily } from "../shared/lib/pretendard-family";
import {
  CATALOG_PRERENDER_URLS,
  installSpeculationRules,
  STUDIO_PREFETCH_URLS,
} from "../shared/lib/speculation-rules";

export function runIdleStartupTasks(): void {
  initializeCreatorContinuity();
  // 홍보 카드, 콘티, 표지처럼 캔버스로 그림을 만드는 화면도 원고와 같은 글꼴을 쓰게 한다.
  registerPretendardFamily();
  const pathname = globalThis.location.pathname;
  const onStudioDocument = pathname === "/studio" || pathname.startsWith("/studio/");
  if (!onStudioDocument) {
    installSpeculationRules({
      urls: STUDIO_PREFETCH_URLS,
      prerenderUrls: CATALOG_PRERENDER_URLS,
      isEnabled: () => getExperimentalFeatureSettingsSnapshot().studioPrerender,
    });
  }
}
