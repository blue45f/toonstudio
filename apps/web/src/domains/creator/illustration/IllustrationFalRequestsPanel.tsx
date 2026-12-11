import { useId, useLayoutEffect } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { IllustrationFalReceiptRow } from "./illustration-fal-recovery";
import {
  canCancelIllustrationFalReceipt, canQueryIllustrationFalReceipt, useIllustrationFalRequests,
  type IllustrationFalRequestsProps,
} from "./use-illustration-fal-requests";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

function stateCopy(row: IllustrationFalReceiptRow): readonly [string, string] {
  if (row.access === "unverified") return ["소유 범위를 확인할 수 없는 이전 기록", "Legacy receipt without a verified owner scope"];
  if (row.access === "different-scope") return ["다른 fal 키에서 접수된 기록", "Submitted with a different fal key"];
  switch (row.recoveryState) {
    case "queued": return ["제공자 대기열", "Queued at provider"];
    case "running": return ["제공자 처리 중", "Running at provider"];
    case "completed": return ["생성 완료 · 결과 복구 가능", "Complete · result can be recovered"];
    case "cancel-requested": return ["취소 요청 접수 · 완료 미확인", "Cancellation requested · not confirmed"];
    case "cancelled": return ["제공자 취소 완료", "Cancelled by provider"];
    case "failed": return ["제공자 처리 실패", "Provider job failed"];
    case "not-found": return ["제공자에서 요청을 찾지 못함", "Request not found at provider"];
  }
  if (row.state === "rejected") return ["제공자 접수 거부", "Submission rejected"];
  if (row.state === "failed") return ["제공자 처리 실패", "Provider job failed"];
  if (!row.requestId || row.state === "submitting" || row.state === "submission-unknown") return ["접수 확인 필요 · 요청 ID 없음", "Submission needs verification · no request ID"];
  return ["접수 기록 · 상태 확인 전", "Submitted · status not checked"];
}

export function IllustrationFalRequestsPanel(props: IllustrationFalRequestsProps & { readonly onBusyChange: (busy: boolean) => void }) {
  const bt = useBilingual("IllustrationFalRequestsPanel");
  const uid = useId();
  const requests = useIllustrationFalRequests(props);
  const { onBusyChange } = props;
  useLayoutEffect(() => { onBusyChange(requests.busy); }, [requests.busy, onBusyChange]);
  useLayoutEffect(() => () => onBusyChange(false), [onBusyChange]);
  const blocked = props.locked || requests.busy;

  return <section aria-labelledby={uid + "-heading"} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 [word-break:keep-all]">
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <h4 id={uid + "-heading"} className="text-sm font-semibold text-fg">{bt("접수된 fal 작업", "Submitted fal jobs")}</h4>
      <button type="button" className={BUTTON} disabled={blocked || !requests.ready} onClick={requests.refresh}>{bt("기기 기록 새로 읽기", "Reload local receipts")}</button>
    </header>
    <p className="text-xs leading-5 text-fg-2">{bt("새로고침 전에 접수된 작업도 기존 요청 ID로 조회할 수 있어요. 새 생성 요청을 보내지 않으며, 완료 이미지는 미리보기에서 확인한 뒤 현재 원고에 직접 적용해요.", "Query an existing request ID after a reload. No new generation request is sent. Review a completed image in preview before explicitly applying it to the current artwork.")}</p>
    {requests.connectionReason ? <p role="status" className="text-xs leading-5 text-fg-2">{requests.connectionReason}</p> : null}
    {requests.error ? <p role="alert" className="rounded-xl border border-bad/40 p-3 text-xs leading-5 text-fg">{requests.error}</p> : null}
    {requests.ready && !requests.error && requests.rows.length === 0 ? <p className="text-xs leading-5 text-fg-2">{bt("이 계정에서 이 기기에 남긴 fal 접수 기록이 없어요.", "This device has no fal receipts for this account.")}</p> : null}
    {requests.rows.length > 0 ? <ul className="min-w-0 space-y-2">
      {requests.rows.map((row, index) => {
        const state = stateCopy(row);
        const current = requests.pending?.operationId === row.operationId;
        return <li key={row.operationId} className="min-w-0 rounded-xl border border-line bg-card p-3">
          <section aria-labelledby={uid + "-row-" + index} className="min-w-0 space-y-2">
            <h5 id={uid + "-row-" + index} className="text-xs font-semibold text-fg">{bt("fal 요청", "fal request")} {index + 1}</h5>
            <p className="text-xs leading-5 text-fg-2">{bt(state[0], state[1])}</p>
            <p className="min-w-0 text-xs leading-5 text-fg-2 [overflow-wrap:anywhere] [word-break:normal]">{row.modelId}</p>
            {row.requestId ? <p className="min-w-0 text-xs leading-5 text-fg-2 [overflow-wrap:anywhere] [word-break:normal]">{bt("요청 ID", "Request ID")}: {row.requestId}</p> : null}
            {row.access !== "current" ? <p className="text-xs leading-5 text-fg-2">{bt("이 기록을 접수한 계정·fal 키를 확인하기 전에는 조회하거나 취소할 수 없어요.", "Querying or cancelling requires the account and fal key that submitted this receipt.")}</p>
              : !row.requestId || row.state === "submitting" || row.state === "submission-unknown" ? <p className="text-xs leading-5 text-fg-2">{bt("fal 작업 내역에서 접수 여부를 확인해 주세요. 이 화면에서는 다시 제출하지 않아요.", "Check submission in your fal job history. This screen does not resubmit the request.")}</p> : null}
            <div className="flex min-w-0 flex-wrap gap-2">
              <button type="button" className={BUTTON} disabled={blocked || !requests.ready || !canQueryIllustrationFalReceipt(row)} onClick={() => void requests.query(row.operationId)}>
                {current && requests.pending?.kind === "query" ? bt("상태 조회 중…", "Querying status…") : bt("상태·결과 조회", "Query status and result")}</button>
              <button type="button" className={BUTTON} disabled={blocked || !requests.ready || !canCancelIllustrationFalReceipt(row)} onClick={() => void requests.cancelProvider(row.operationId)}>
                {current && requests.pending?.kind === "cancel" ? bt("취소 응답 대기 중…", "Waiting for cancellation…") : bt("제공자 작업 취소", "Cancel provider job")}</button>
            </div>
          </section>
        </li>;
      })}
    </ul> : null}
    {requests.pending ? <div className="space-y-2">
      <p role="status" className="text-xs leading-5 text-fg-2">{requests.pending.kind === "query" ? bt("기존 요청을 한 번 조회하고 있어요.", "Querying the existing request once.") : bt("제공자에 취소를 요청하고 있어요. 취소 완료 여부는 응답으로 확인해요.", "Requesting cancellation from the provider. Its response determines whether cancellation is confirmed.")}</p>
      <button type="button" className={BUTTON} onClick={requests.stopWaiting}>{requests.pending.kind === "query" ? bt("조회 대기 중단", "Stop waiting for query") : bt("취소 응답 대기 중단", "Stop waiting for cancellation")}</button>
    </div> : null}
    {requests.notice ? <p role="status" className="text-xs leading-5 text-fg-2">{requests.notice}</p> : null}
    <p className="text-xs leading-5 text-fg-2">{bt("대기 중단은 이 화면의 응답 대기만 멈춰요. ‘제공자 작업 취소’는 별도의 원격 요청이며, 이미 완료된 작업의 취소나 과금 환불을 보장하지 않아요.", "Stopping local waiting only stops this screen from waiting. ‘Cancel provider job’ sends a separate remote request and does not guarantee cancellation of a completed job or a refund.")}</p>
  </section>;
}
