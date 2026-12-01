import type { ReactElement } from "react";

import type { NotificationStatus } from "./use-example-notification";

interface RhythmOperationStatusProps {
  readonly channel: "analysis" | "json" | "svg" | "clipboard";
  readonly status: NotificationStatus;
  readonly retry: () => void;
  readonly pending: boolean;
  readonly isEn: boolean;
}

export function RhythmOperationStatus({ channel, status, retry, pending, isEn }: RhythmOperationStatusProps): ReactElement | null {
  if (status === "idle") return null;
  const isCopy = channel === "clipboard";
  let message: string;
  if (isCopy) {
    if (status === "failed") message = isEn ? "Clipboard copy failed; the original text is preserved." : "클립보드에 복사하지 못했어요. 원문은 그대로 있어요.";
    else if (status === "pending") message = isEn ? "Waiting for the clipboard response…" : "클립보드 응답을 기다리고 있어요…";
    else message = isEn ? "Clipboard copy completed. This does not confirm document or file storage." : "클립보드에 복사했어요. 원고나 파일이 저장됐다는 뜻은 아니에요.";
  } else {
    if (status === "failed") message = isEn ? "Example notification failed; the in-memory result is preserved." : "예제 결과를 알리지 못했어요. 메모리 계산 결과는 그대로 있어요.";
    else if (status === "pending") message = isEn ? "Notifying the example result…" : "예제 결과를 알리는 중이에요…";
    else if (status === "local-only") message = isEn ? "No example receiver is connected; only the in-memory preview changed." : "연결된 예제 수신자가 없어요. 화면의 메모리 미리보기만 바뀌었어요.";
    else message = isEn ? "Example result notified. No document apply or save was confirmed." : "예제 결과를 알렸어요. 원고에 적용되거나 저장됐다는 뜻은 아니에요.";
  }
  const testId = isCopy ? "rhythm-copy-status" : `rhythm-notification-${channel}`;
  const retryTestId = isCopy ? "retry-clipboard" : `retry-${channel}-notification`;
  return (
    <div data-testid={testId} role={status === "failed" ? "alert" : "status"} className="space-y-2 rounded-lg border border-line bg-panel p-3 text-xs text-fg-2">
      <p>{message}</p>
      {status === "failed" ? <button type="button" data-testid={retryTestId} disabled={pending} onClick={retry} className="min-h-11 rounded-lg border border-line px-3 py-2 font-semibold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">{isEn ? "Retry the same result" : "같은 결과 다시 시도"}</button> : null}
    </div>
  );
}
