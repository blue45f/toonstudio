import { createElement } from "react";
import { createRoot } from "react-dom/client";

import { AiDataTransferReview, type AiDataTransferReviewRequest } from "./AiDataTransferReview";
import { type AiDataTransferConsent } from "./ai-data-transfer-policy";
import { aiSharedStatusText } from "./ai-status-i18n";
import { UserAiTransportError } from "./user-ai-transport-error";

let reviewActive = false;

/** DOM이 없거나 다른 요청을 검토 중이면 자동 분류하지 않고 전송을 막는다. */
export function requestOpenRouterTransferReview(request: AiDataTransferReviewRequest, signal?: AbortSignal): Promise<AiDataTransferConsent> {
  const rejected = () => new UserAiTransportError("privacy-blocked", aiSharedStatusText("shared.aiStatus.privacy.reviewCancelled", "이번 OpenRouter 전송을 승인하지 않아 요청을 중단했어요. 다른 AI로 자동 전송하지 않았어요."));
  if (typeof document === "undefined" || !document.body || signal?.aborted || reviewActive) return Promise.reject(rejected());
  reviewActive = true;
  const previousFocus = document.activeElement;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (consent: AiDataTransferConsent | null) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      queueMicrotask(() => {
        root.unmount();
        host.remove();
        reviewActive = false;
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
        if (consent) resolve(consent);
        else reject(rejected());
      });
    };
    const onAbort = () => finish(null);
    signal?.addEventListener("abort", onAbort, { once: true });
    root.render(createElement(AiDataTransferReview, { request, onComplete: finish }));
  });
}
