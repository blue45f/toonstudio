import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

import { StudioImageFilterWorkerError } from "../workspace/image-filter-worker-error";

const NOTICE_MS = 6_000;
let shownUntil = 0;

/** 슬라이더를 움직이는 동안 같은 말이 쌓이지 않게, 떠 있는 동안에는 다시 알리지 않는다. 알림은 두 줄까지만 보이므로 짧게 쓴다. */
export function announceStudioFilterSkipped(now = Date.now()): void {
  if (now < shownUntil) return;
  shownUntil = now + NOTICE_MS;
  toast(translateBilingualPair("studio.filterSkipped",
    "그림이 커서 필터를 건너뛰었어요. 반경이나 품질을 줄여 보세요.",
    "Picture too large for this filter. Try a smaller radius or quality."),
  { tone: "info", durationMs: NOTICE_MS });
}

/** 계산이 시간 한도를 넘겨 멈췄을 때만 할 일을 말한다. 다른 까닭이면 null. */
export function studioFilterTimeoutText(cause: unknown): string | null {
  return cause instanceof StudioImageFilterWorkerError && cause.code === "computeTimeout"
    ? translateBilingualPair("studio.filterSkipped",
      "필터 계산이 오래 걸려 멈췄어요. 반경이나 품질을 줄여 보세요.",
      "Filter stopped: it took too long. Try a smaller radius or quality.")
    : null;
}
