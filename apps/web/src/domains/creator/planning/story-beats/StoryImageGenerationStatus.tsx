import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryImageGenerationStatus as ImageStatus } from "./use-story-image-generation";

export function StoryImageGenerationStatus({ status, busy, onCancel, onRetry, disabled = false }: {
  readonly status: ImageStatus; readonly busy: boolean; readonly onCancel: () => void;
  readonly onRetry: () => void; readonly disabled?: boolean;
}) {
  const bt = useBilingual("studio.story.imageStatus");
  const completed = status.jobs.filter((job) => job.state === "completed").length;
  const failures = status.jobs.filter((job) => job.state === "failed");
  return <section aria-label={bt("이미지 생성 상태", "Image generation status")} className="min-w-0 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="text-xs leading-relaxed text-fg-2">{bt("통합 AI 설정의 현재 이미지 연결을 사용해요. 참조 소재를 먼저 준비한 뒤 빈 컷을 최대 24개까지 생성해요. 기기에 따라 동시에 최대 3개까지 처리해요. 설정한 공급자의 요금과 사용 한도가 적용돼요.", "Uses your current unified image AI connection. Prepares reference assets, then generates up to 24 empty panels per batch, with up to three in progress depending on the device. Your provider's pricing and limits apply.")}</p>
    <p className="mt-2 text-xs leading-relaxed text-fg-2">{bt("이 화면을 닫으면 결과 대기가 중지돼요. 완료되어 문서에 적용된 이미지는 문서 저장 상태를 확인해 주세요. 서버에서 실행 중인 요청이 자동 취소되거나 재개되지는 않아요.", "Closing this screen stops waiting for results. Check document save status for images already applied. Requests running at a server are not automatically cancelled or resumed.")}</p>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <p role="status" aria-live="polite">{status.jobs.length ? bt(`${completed}/${status.jobs.length}개 완료`, `${completed}/${status.jobs.length} completed`) : bt("생성 대기", "Ready to generate")}</p>
      {busy && <button type="button" onClick={onCancel} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold">{bt("중지 (Esc)", "Stop (Esc)")}</button>}
      {failures.length > 0 && <button type="button" onClick={onRetry} disabled={busy || disabled} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold disabled:opacity-50">{bt("실패한 항목만 재시도", "Retry failed items")}</button>}
    </div>
    {status.message && <p className="mt-2 text-sm text-fg-2">{status.message}</p>}
    {failures.length > 0 && <ul className="mt-2 space-y-2" aria-label={bt("생성 오류", "Generation errors")}>
      {failures.map((job) => <li key={`${job.kind}:${job.id}`} className="break-words rounded-lg border border-line bg-panel p-2 text-sm text-fg"><strong>{job.label}</strong>: {job.error}</li>)}
    </ul>}
  </section>;
}
