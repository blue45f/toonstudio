import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { motionOperation, motionResourceIdSchema, type MotionJob } from "./motion-production-contract";
import type { MotionProductionManager } from "./motion-production-manager";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const STATES = {
  "submission-unknown": ["접수 확인 필요", "Submission uncertain"], rejected: ["접수 거절", "Request rejected"],
  queued: ["대기 중", "Queued"], running: ["생성 중", "Generating"], ready: ["공급자 생성 완료 · 원본 받기 필요", "Provider finished · retrieve original"],
  completed: ["원본 저장 완료", "Original saved"], failed: ["생성 실패", "Generation failed"], blocked: ["공급자에서 제한됨", "Restricted by provider"],
} as const;

export function MotionJobRow({ job, manager, busy, handleOriginal, allowEditor = true, sendToBoard, boardPending }: {
  readonly job: MotionJob; readonly manager: MotionProductionManager; readonly busy: boolean;
  readonly handleOriginal: (save: boolean) => void; readonly allowEditor?: boolean;
  readonly sendToBoard?: () => void; readonly boardPending?: boolean;
}) {
  const t = useBilingual("studio.motion.job"); const id = useId(); const [recoverId, setRecoverId] = useState("");
  const operation = motionOperation(job.operation); const label = STATES[job.state];
  return <li className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-3">
    <h3 className="text-sm font-semibold">{t(operation.ko, operation.en)} · {t(label[0], label[1])}</h3>
    {typeof job.payload.prompt === "string" && <p className="break-words text-sm text-fg-2">{job.payload.prompt}</p>}
    {job.providerId && <p className="break-all text-xs text-fg-2">{t("작업 ID", "Task ID")}: {job.providerId}</p>}
    <div className="flex flex-wrap gap-2">{job.providerId && !["completed", "failed", "blocked"].includes(job.state) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void manager.refresh(job.id)}>{t("진행 상태 확인", "Check progress")}</button>}
      {job.state === "ready" && <button type="button" className={BUTTON} disabled={busy} onClick={() => void manager.collect(job.id)}>{t("원본 받아 보관", "Retrieve and store original")}</button>}
      {job.state === "completed" && <><button type="button" className={BUTTON} disabled={busy} onClick={() => handleOriginal(true)}>{t("원본 다운로드", "Download original")}</button>
        {job.kind === "video" && allowEditor && <button type="button" className={BUTTON} disabled={busy} onClick={() => handleOriginal(false)}>{t("영상 편집에 추가", "Add to video editor")}</button>}
        {job.kind === "image" && sendToBoard && <button type="button" className={BUTTON} disabled={busy || boardPending} onClick={sendToBoard}>{t("창작 보드로 보내기", "Send to creative board")}</button>}
      </>}</div>
    {job.state === "submission-unknown" && !job.providerId && <div className="min-w-0 space-y-2"><p className="text-sm leading-6 text-fg-2">{t("같은 요청을 자동으로 다시 보내지 않습니다. 공급자 계정에서 접수 여부와 이 입력의 작업 ID를 확인한 뒤 복구하세요.", "This request is never automatically resubmitted. Confirm acceptance and the matching task ID in your provider account before recovery.")}</p><label htmlFor={id} className="block text-sm">{t("복구할 작업 ID", "Task ID to recover")}<input id={id} className={FIELD + " mt-1"} value={recoverId} inputMode="numeric" maxLength={20} disabled={busy} onChange={(event) => setRecoverId(event.target.value)} /></label><button type="button" className={BUTTON} disabled={busy || !motionResourceIdSchema.safeParse(recoverId).success} onClick={() => void manager.recover(job.id, recoverId)}>{t("ID로 기록 복구", "Recover record by ID")}</button></div>}
  </li>;
}
