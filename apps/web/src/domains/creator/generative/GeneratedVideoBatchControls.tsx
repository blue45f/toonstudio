import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { GeneratedVideoProviderJob } from "./generated-video-provider";
import type { createGeneratedVideoProviderManager, GeneratedVideoProviderSnapshot } from "./generated-video-provider-manager";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
type Manager = ReturnType<typeof createGeneratedVideoProviderManager>;
export function GeneratedVideoBatchControls({ state, manager }: { readonly state: GeneratedVideoProviderSnapshot; readonly manager: Manager }) {
  const ids = [...new Set(state.jobs.flatMap((job) => job.batch ? [job.batch.id] : []))];
  return <div className="min-w-0 space-y-3">{ids.map((id) => <BatchGroup key={id} id={id} jobs={state.jobs.filter((job) => job.batch?.id === id)}
    busy={state.busy} active={state.activeBatchId === id} uncertain={state.jobs.some((job) => job.state === "submission-unknown")} manager={manager} />)}</div>;
}
function BatchGroup({ id, jobs, busy, active, uncertain, manager }: { readonly id: string; readonly jobs: readonly GeneratedVideoProviderJob[];
  readonly busy: boolean; readonly active: boolean; readonly uncertain: boolean; readonly manager: Manager }) {
  const t = useBilingual("studio.generative.videoBatchControls"); const [confirmed, setConfirmed] = useState(false);
  const prepared = jobs.filter((job) => job.state === "prepared" && !job.cancellationRequested).length;
  const submitted = jobs.filter((job) => job.providerRequestId).length;
  const completed = jobs.filter((job) => job.state === "completed").length;
  const failed = jobs.filter((job) => job.state === "failed").length;
  const cancelled = jobs.filter((job) => job.state === "cancelled").length;
  const pending = jobs.some((job) => !["completed", "failed", "cancelled"].includes(job.state));
  return <section aria-label={t("일괄 영상 생성 상태", "Batch video generation status")} className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-3">
    <h3 className="text-base font-semibold">{t(`일괄 생성 ${jobs.length}컷`, `Batch of ${jobs.length} cuts`)}</h3>
    <p className="break-words text-sm text-fg-2">{t(`미접수 ${prepared} · 접수됨 ${submitted} · 원본 저장 ${completed} · 실패 ${failed} · 취소 ${cancelled}`,
      `Unsubmitted ${prepared} · Submitted ${submitted} · Originals saved ${completed} · Failed ${failed} · Cancelled ${cancelled}`)}</p>
    {prepared > 0 && <p role="status" className="text-sm leading-6 text-fg-2">{active
      ? t("최대3개씩 진행하며 원본을 저장한 뒤 다음 컷을 접수합니다. 현재 대기를 멈추거나 이 화면을 떠나면 남은 접수도 멈춥니다.", "Up to 3 jobs progress at once. The next cut is submitted after an original is saved. Stopping the wait or leaving this screen also pauses remaining submissions.")
      : t("남은 미접수 컷이 보관돼 있어요. 새로고침 후 자동으로 유료 접수하지 않습니다. 확인하고 재개하면 보관된 원본과 설정을 사용합니다.", "Unsubmitted cuts are preserved. Reloading does not submit paid requests. Explicitly resume to use the saved originals and settings.")}</p>}
    {!active && prepared > 0 && <label className="flex min-h-11 items-center gap-3 text-sm">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={confirmed} disabled={busy || uncertain} onChange={(event) => setConfirmed(event.target.checked)} />
      <span>{t(`보관한 미접수 ${prepared}컷의 생성 비용을 확인했어요.`, `I confirm the generation cost for the ${prepared} saved, unsubmitted cuts.`)}</span>
    </label>}
    <div className="flex flex-wrap gap-2">
      {!active && prepared > 0 && <button type="button" className={BUTTON} disabled={busy || uncertain || !confirmed} onClick={() => { void manager.resumeBatch(id, confirmed); setConfirmed(false); }}>{t("남은 컷 접수 재개", "Resume remaining submissions")}</button>}
      {active && <button type="button" className={BUTTON} onClick={() => manager.stopWaiting()}>{t("남은 컷 접수 중단", "Pause remaining submissions")}</button>}
      {pending && <button type="button" className={BUTTON} onClick={() => { setConfirmed(false); void manager.cancelBatch(id); }}>{t("이 배치 접수 중단·취소 요청", "Stop and request cancellation for this batch")}</button>}
    </div>
    {pending && <p className="text-sm leading-6 text-fg-2">{t("취소는 미접수 컷부터 중단하고 접수된 작업에 순서대로 요청합니다. 공급자의 취소 확인 전까지 완료·환불로 표시하지 않으며 이미 저장한 원본은 유지합니다.", "Cancellation first stops unsubmitted cuts, then requests cancellation for submitted jobs in order. Until confirmed by the provider, cancellation and refunds are not assumed. Saved originals are retained.")}</p>}
  </section>;
}
