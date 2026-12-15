import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrDocumentState } from "./story-beat-types";
import { useStoryDurableImages } from "./use-story-durable-images";
import { storyDurableResultsPresent } from "./story-durable-image-results";
import { storyDurableInputKey } from "./story-durable-image-plan";
import { storyImageReceiptActive } from "./story-durable-image-storage";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
export function StoryDurableImageControls({ document, onChange, readOnly = false, readCurrent }: { readonly document: PlotrDocumentState; readonly onChange: (document: PlotrDocumentState, guard?: () => boolean) => boolean | void | Promise<boolean | void>; readonly readOnly?: boolean; readonly readCurrent?: () => PlotrDocumentState }) {
  const bt = useBilingual("studio.story.durableImages");
  const queue = useStoryDurableImages(document, onChange, readOnly, readCurrent);
  const fingerprint = storyDurableInputKey(document);
  const emptyCuts = document.cuts.filter((cut) => !cut.generatedImage).length;
  const active = queue.receipts.some(storyImageReceiptActive);
  return <details className="min-w-0 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <summary className="flex min-h-11 cursor-pointer items-center font-bold">{bt("백그라운드 이미지 생성 · Creator Runtime", "Background image generation · Creator Runtime")}</summary>
    <div className="mt-3 grid min-w-0 gap-3">
      <p className="text-fg-2">{bt("설정에 연결한 Creator Runtime의 SDXL·IP-Adapter로 빈 컷을 한 번에 최대 24개 생성해요. 필요한 소재를 먼저 만들고 참조 이미지를 함께 전달해요. 서버가 켜져 있으면 탭을 닫아도 작업이 이어져요.", "Generate up to 24 empty panels using SDXL and IP-Adapter on your configured Creator Runtime. Required assets are generated first. The server continues while this tab is closed, as long as the runtime stays on.")}</p>
      <p className="text-xs text-fg-2">{bt("모델 설치와 GPU가 필요해요. 참조는 한 장당 8MiB, 이미지당 8장까지 지원하며 얼굴·화풍 일치는 직접 검토해 주세요. 생성 중 원고를 바꾸면 결과 ZIP으로 원본을 받을 수 있어요.", "Requires installed models and a GPU. References are limited to 8 MiB each and eight per image. Review identity and style fidelity. If the draft changes, download the resulting originals as a ZIP.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={readOnly || queue.busy || !queue.ready || active || !emptyCuts} onClick={() => { void queue.manager.submit(); }}>{bt(`빈 컷 ${Math.min(24, emptyCuts)}개 서버에 맡기기`, `Queue ${Math.min(24, emptyCuts)} empty panels`)}</button>
        <button type="button" className={BUTTON} disabled={queue.busy} onClick={() => { void queue.manager.load(); }}>{bt("기기 기록 다시 읽기", "Reload saved requests")}</button>
        {queue.busy && <button type="button" className={BUTTON} onClick={() => queue.manager.stopTransfer()}>{bt("현재 연결 작업 중지", "Stop current transfer")}</button>}
      </div>
      {(queue.message || queue.error) && <p role={queue.error ? "alert" : "status"} className="break-words leading-relaxed">{queue.error ?? queue.message}</p>}
      <ul className="grid min-w-0 gap-3" aria-label={bt("저장된 생성 작업", "Saved generation requests")}>{queue.receipts.map((receipt) => {
        const state = receipt.job?.state;
        const label = receipt.submission === "rejected" ? bt("접수 거절", "Request rejected") : !state ? bt("접수 결과 미확인", "Submission unconfirmed") : state === "queued" ? bt("대기", "Queued") : state === "running" ? bt("생성 중", "Generating") : state === "succeeded" ? bt("완료", "Complete") : state === "cancelled" ? bt("취소됨", "Cancelled") : state === "interrupted" ? bt("서버 재시작으로 중단", "Interrupted by server restart") : bt("실패", "Failed");
        const changed = receipt.inputKey !== fingerprint;
        const applied = storyDurableResultsPresent(document, receipt);
        return <li key={receipt.id} className="grid min-w-0 gap-2 rounded-lg border border-line bg-card p-3">
          <p className="font-semibold">{label} · {receipt.targets.filter((target) => target.kind === "cut").length}{bt("컷", " panels")} {receipt.job ? `· ${receipt.job.progress}%` : ""}</p>
          {receipt.job?.error && <p className="break-words text-xs text-fg-2">{receipt.job.error}</p>}
          {changed && state === "succeeded" && !applied && <p className="text-xs text-fg-2">{bt("원고가 바뀌었어요. ZIP으로 원본을 받아 필요한 이미지를 가져오세요.", "The draft changed. Download the original images and import the ones you need.")}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={queue.busy} onClick={() => { void queue.manager.refresh(receipt.id); }}>{bt("서버 기록 확인", "Check server record")}</button>
            {!receipt.job && <button type="button" className={BUTTON} disabled={readOnly || queue.busy} onClick={() => { void queue.manager.retrySubmission(receipt.id); }}>{bt("같은 요청 다시 전송", "Resend the same request")}</button>}
            {storyImageReceiptActive(receipt) && <button type="button" className={BUTTON} disabled={queue.busy} onClick={() => { void queue.manager.cancel(receipt.id); }}>{bt("서버 작업 취소", "Cancel server job")}</button>}
            {state === "succeeded" && <>
              <button type="button" className={BUTTON} disabled={readOnly || queue.busy || changed || applied} onClick={() => { void queue.manager.apply(receipt.id); }}>{applied ? bt("원고에 반영됨", "Applied to draft") : bt("검증 후 원고에 반영", "Verify and apply to draft")}</button>
              <button type="button" className={BUTTON} disabled={queue.busy} onClick={() => { void queue.download(receipt.id); }}>{bt("결과 원본 ZIP", "Original results ZIP")}</button>
            </>}
            {!storyImageReceiptActive(receipt) && <button type="button" className={BUTTON} disabled={queue.busy} onClick={() => { void queue.manager.forget(receipt.id); }}>{bt("기기 기록 지우기", "Remove local record")}</button>}
          </div>
        </li>;
      })}</ul>
    </div>
  </details>;
}
