import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioBg3dShotBatchRecoverySession } from "./studio-bg3d-shot-batch-recovery-store";
import { resolveStudioBg3dShotBatchRecoveryDegradedReason } from "../status-i18n/studio-producer-error-i18n-shot-batch-recovery";

interface RecoveryNotice {
  readonly session: Pick<StudioBg3dShotBatchRecoverySession, "mode" | "degradedReason">;
  readonly completedShots: number;
  readonly transitionFailed: boolean;
  readonly aborted: boolean;
  readonly accessRevoked: boolean;
  readonly budgetExceeded: boolean;
  readonly failureMessage: string;
}

function text(ko: string, en: string) {
  return translateBilingualPair("StudioBg3dShotBatchRecoveryNotice", ko, en);
}

/** 실패한 컷을 복구 가능 수에 포함하지 않는다. 접근권을 잃었으면 재시도나 저장 위치를 안내하지 않는다. */
export function describeShotBatchRecovery({
  session, completedShots, transitionFailed, aborted, accessRevoked, budgetExceeded, failureMessage,
}: RecoveryNotice): string {
  if (accessRevoked) {
    return text("작품 열람 권한이나 저장 대상이 바뀌어 컷 내보내기를 중단했어요.",
      "Shot export stopped because access to the work or the save destination changed.");
  }
  const location = session.mode === "durable"
    ? text("브라우저 복구 저장소", "browser recovery storage")
    : text("현재 탭 메모리", "this tab’s memory");
  const retained = completedShots > 0
    ? text("완료한 컷 {count}개는 {location}에 남아 있어요.", "Completed shots saved in {location} ({count}).")
      .replace("{count}", String(completedShots)).replace("{location}", location)
    : "";
  const warning = transitionFailed
    ? text("진행 상황을 저장하지 못해 다음에 이 컷을 다시 확인해요.", "Progress could not be saved. This shot will be checked again.")
    : session.degradedReason ? resolveStudioBg3dShotBatchRecoveryDegradedReason(session.degradedReason) : "";
  const cause = aborted || budgetExceeded ? "" : failureMessage;
  const outcome = aborted ? text("컷 내보내기를 중단했어요.", "Shot export stopped.")
    : budgetExceeded ? text("한 번에 내보낼 수 있는 용량을 넘었어요.", "These shots exceed the export size limit.")
    : text("컷을 모두 내보내지 못했어요.", "Shot export could not finish.");
  const next = budgetExceeded && !aborted
    ? text("컷이나 패스 수를 줄여 주세요.", "Select fewer shots or passes.")
    : text("같은 설정으로 다시 시도해 주세요.", "Try again with the same settings.");
  return [outcome, retained, next, cause, warning].filter(Boolean).join(" ");
}
