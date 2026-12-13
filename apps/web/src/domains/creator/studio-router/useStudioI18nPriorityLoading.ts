import { useEffect } from "react";

import {
  preloadStudioI18nCore,
  retryFailedStudioI18nNamespaces,
  scheduleStudioI18nDeferredLoad,
} from "../localization/studio-i18n-priority-loader";

import { useI18n } from "@/shared/lib/i18n-core";

export function useStudioI18nPriorityLoading(): void {
  const lang = useI18n((state) => state.lang);

  useEffect(() => {
    const controller = new AbortController();
    // 같은 작업 안에서 즉시 해제되는 이전 화면은 요청을 시작하지 않는다.
    // 실제 언어 변경이나 이탈에는 아래의 취소 신호를 그대로 쓴다.
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void preloadStudioI18nCore({
        locale: lang,
        signal: controller.signal,
      }).then((report) => retryFailedStudioI18nNamespaces(
        report,
        { locale: lang, signal: controller.signal },
      )).catch(() => undefined);
    });

    const cancelDeferred = scheduleStudioI18nDeferredLoad({
      locale: lang,
      signal: controller.signal,
    });
    return () => {
      cancelDeferred();
      controller.abort();
    };
  }, [lang]);
}
