import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { isLegacyLocalStudioLoraJob } from "./studio-lora-legacy-presets";
import { STUDIO_LORA_TRAINING_COPY } from "./studio-lora-training-i18n";

import { isStudioLoraPollingJob } from "./studio-lora-job-manager";
import { isUsableStudioLoraModel, studioLoraJobErrorText, type StudioLoraTrainingJob } from "./studio-lora-training";

interface Props {
  readonly jobs: readonly StudioLoraTrainingJob[];
  readonly onRefresh: (id: string, verify?: boolean) => Promise<void>;
  readonly onCancel: (id: string) => Promise<void>;
  readonly onRecover: (id: string, requestId: string) => Promise<void>;
  readonly onRemove: (id: string) => void;
  readonly onSelect?: (id: string) => void;
}

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50";

function JobCard({ job, ...actions }: Omit<Props, "jobs"> & { readonly job: StudioLoraTrainingJob }) {
  const bt = useBilingual("StudioLoraJobList");
  const inputId = useId();
  const [requestId, setRequestId] = useState("");
  const [working, setWorking] = useState(false);
  const copy = STUDIO_LORA_TRAINING_COPY[useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en")];
  if (isLegacyLocalStudioLoraJob(job)) {
    return <li className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3 [word-break:keep-all]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words text-sm font-bold text-fg">{job.characterLabel}</span>
        <span role="status" className="rounded-full bg-accent-soft px-2 py-1 text-xs font-semibold text-accent">{copy.legacyStatus}</span>
      </div>
      <p className="text-xs leading-5 text-fg-2">{copy.legacyDescription}</p>
      <p className="text-xs leading-5 text-fg-2">{copy.legacyImages} {job.trainingImageCount}</p>
    </li>;
  }
  const status = job.lifecycle === "preparing" ? bt("이미지 올리는 중", "Uploading images")
    : job.lifecycle === "submitting" || job.lifecycle === "submission-unknown" ? bt("접수 확인 필요", "Submission unconfirmed")
      : job.lifecycle === "cancel-requested" ? bt("취소 요청 중", "Cancellation requested")
        : job.lifecycle === "cancelled" ? bt("취소됨", "Cancelled")
          : job.lifecycle === "unverified" ? bt("결과 확인 필요", "Verification required")
            : job.status === "completed" ? bt("완료", "Completed")
              : job.status === "failed" ? bt("실패", "Failed")
                : job.status === "training" ? bt("학습 중", "Training") : bt("대기 중", "Queued");
  const perform = async (run: () => Promise<void>) => {
    if (working) return;
    setWorking(true); try { await run(); } finally { setWorking(false); }
  };
  return <li className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3 [word-break:keep-all]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 break-words text-sm font-bold text-fg">{job.characterLabel}</span>
      <span role="status" className="rounded-full bg-accent-soft px-2 py-1 text-xs font-semibold text-accent">{status}</span>
    </div>
    <p className="text-xs leading-5 text-fg-2">{job.kind === "style" ? bt("화풍 학습", "Style training") : bt("캐릭터 학습", "Character training")} · {job.triggerWord}</p>
    {job.providerRequestId ? <p className="break-all text-xs text-fg-2">fal · {job.providerRequestId}</p> : null}
    {job.lastError ? <p className="text-xs leading-5 text-danger">{studioLoraJobErrorText(job)}</p> : null}
    {job.lifecycle === "cancel-requested" ? <p className="text-xs leading-5 text-fg-2">{bt("실행 중인 작업은 취소 요청 후에도 완료되거나 요금이 발생할 수 있어요. 실제 결과를 계속 확인해요.", "A running job may finish or incur charges after cancellation is requested. Its actual result will still be checked.")}</p> : null}
    <div className="flex flex-wrap gap-2">
      {isStudioLoraPollingJob(job) || job.lifecycle === "unverified" ? <button type="button" className={BUTTON} disabled={working} onClick={() => void perform(() => actions.onRefresh(job.id, true))}>{bt("상태 새로고침", "Refresh status")}</button> : null}
      {isStudioLoraPollingJob(job) || job.lifecycle === "preparing" ? <button type="button" className={BUTTON} disabled={working} onClick={() => void perform(() => actions.onCancel(job.id))}>{bt("학습 취소 요청", "Request cancellation")}</button> : null}
      {isUsableStudioLoraModel(job) && job.loraFileUrl ? <>
        <a className={BUTTON} href={job.loraFileUrl} target="_blank" rel="noopener noreferrer">{bt("LoRA 파일 열기", "Open LoRA file")}</a>
        {actions.onSelect ? <button type="button" className={BUTTON} onClick={() => actions.onSelect?.(job.id)}>{bt("이 모델로 생성", "Use this model")}</button> : null}
      </> : null}
      {(job.status === "completed" || job.status === "failed") && job.lifecycle !== "unverified" ? <button type="button" className={BUTTON} aria-label={`${job.characterLabel} ${bt("학습 기록 지우기", "remove training record")}`} onClick={() => actions.onRemove(job.id)}>{bt("기록 지우기", "Remove record")}</button> : null}
    </div>
    {(job.lifecycle === "submitting" || job.lifecycle === "submission-unknown") && !job.providerRequestId ? <div className="grid gap-2 rounded-lg border border-line p-2">
      <p className="text-xs leading-5 text-fg-2">{bt("fal 작업 내역에서 같은 학습의 요청 ID를 확인해 주세요. ID 확인은 새 학습을 접수하지 않아요.", "Find this training request in your fal history. Verifying its ID does not submit new training.")}</p>
      <label htmlFor={inputId} className="text-xs font-semibold text-fg">{bt("fal 요청 ID", "fal request ID")}</label>
      <input id={inputId} value={requestId} onChange={(event) => setRequestId(event.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-3 text-sm text-fg" />
      <button type="button" className={BUTTON} disabled={working || !requestId.trim()} onClick={() => void perform(() => actions.onRecover(job.id, requestId.trim()))}>{bt("기존 요청 확인", "Verify existing request")}</button>
    </div> : null}
  </li>;
}

export function StudioLoraJobList({ jobs, ...actions }: Props) {
  if (!jobs.length) return null;
  return <ul className="mt-3 grid gap-2">{jobs.map((job) => <JobCard key={job.id} job={job} {...actions} />)}</ul>;
}
