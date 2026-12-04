import { useEffect, useState } from "react";

import type { StudioBg3dWebglContextState } from "./studio-bg3d-webgl-context-guard";
import {
  STUDIO_BG3D_WEBGL_RECOVERY_EVENT,
  type StudioBg3dWebglRecoveryNoticeDetail,
} from "./studio-bg3d-webgl-context-recovery";

/**
 * 전역 BG3D WebGL 컨텍스트 복구 이벤트를 구독해 푸터 상태 배너에 연결한다.
 */
export function useStudioBg3dWebglContextState(): StudioBg3dWebglContextState {
  const [contextState, setContextState] = useState<StudioBg3dWebglContextState>("active");

  useEffect(() => {
    const onRecovery = (event: Event) => {
      const detail = (event as CustomEvent<StudioBg3dWebglRecoveryNoticeDetail | undefined>).detail;
      const phase = detail?.snapshot?.phase;
      if (!phase || phase === "healthy" || phase === "restored") {
        setContextState("active");
        return;
      }
      setContextState(phase === "degraded" ? "restoring" : "lost");
    };
    window.addEventListener(STUDIO_BG3D_WEBGL_RECOVERY_EVENT, onRecovery);
    return () => window.removeEventListener(STUDIO_BG3D_WEBGL_RECOVERY_EVENT, onRecovery);
  }, []);

  return contextState;
}
