import { useEffect, useRef } from "react";

import { isStudioInspectorImageToolWakeDetail, STUDIO_INSPECTOR_IMAGE_TOOL_WAKE_EVENT } from "./studio-inspector-image-tool-channel";

import type { StudioInspectorRoute } from "../studio-inspector-layout";

import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", { "studio.inspectorImageTool.opening": "속성 패널을 여는 중이에요. 선택한 그림을 확인한 뒤 도구로 이동해요." });
registerI18nLocaleEntries("en", { "studio.inspectorImageTool.opening": "Opening properties. The selected image will be checked before opening the tool." });

/** 상시 헤더에서 데스크톱 패널과 모바일 속성 시트의 기존 열기 경로를 함께 사용한다. */
export function useStudioImageToolInspectorWake(openInspectorRoute: (route: StudioInspectorRoute) => void): void {
  const latest = useRef(openInspectorRoute);
  latest.current = openInspectorRoute;
  useEffect(() => {
    const wake = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioInspectorImageToolWakeDetail(detail) || detail.handled) return;
      detail.handled = true;
      latest.current(detail.route);
    };
    window.addEventListener(STUDIO_INSPECTOR_IMAGE_TOOL_WAKE_EVENT, wake);
    return () => window.removeEventListener(STUDIO_INSPECTOR_IMAGE_TOOL_WAKE_EVENT, wake);
  }, []);
}
