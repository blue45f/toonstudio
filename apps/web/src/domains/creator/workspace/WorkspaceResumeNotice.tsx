import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { WorkspaceResumeSnapshot } from "./studio-workspace-resume";

export function WorkspaceResumeNotice({ snapshot, onRetry }: {
  readonly snapshot: WorkspaceResumeSnapshot;
  readonly onRetry: () => void;
}) {
  const bt = useBilingual("WorkspaceResumeNotice");
  if (snapshot.status !== "unavailable" && snapshot.status !== "storage-error") return null;
  const missing = snapshot.status === "unavailable";
  return <section className="workspace-notice workspace-resume-notice" role="status" data-workspace-resume-notice={snapshot.status}>
    <p>{missing
      ? bt("최근 원고가 삭제·보관됐거나 이 기기에 없어요. 다른 원고를 대신 열지는 않았어요.", "The last manuscript is archived, deleted or unavailable on this device. No other manuscript has been substituted.")
      : bt("이어하기 정보를 읽지 못했어요. 저장 공간을 확인할 때까지 이전 작업 위치로 이동하지 않아요.", "Resume details could not be read. The previous destination will not be used until storage is checked.")}</p>
    {snapshot.target ? <Link href={snapshot.target.href}>{missing ? bt("원고 목록 확인", "Check manuscripts") : bt("저장 공간 확인", "Check storage")}</Link> : null}
    <button type="button" onClick={onRetry}>{bt("이어하기 다시 확인", "Recheck resume")}</button>
  </section>;
}
