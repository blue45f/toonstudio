import { useEffect, useState } from "react";
import type { StudioWorkSessionCreate } from "@toonstudio/studio-project-model/work-session";
import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { listStudioVirtualSpaceReviewSubjects, type StudioVirtualSpaceReviewChoices } from "../virtual-space/studio-virtual-space-review-invitation";
import { useStudioReviewRoster } from "../virtual-space/use-studio-review-roster";
import { useStudioSessionFormDraft } from "./use-studio-session-form-draft";
import type { StudioWorkSessionController } from "./studio-work-session-controller";

const control = "min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm";
export function StudioWorkSessionComposer({ workId, actorId, controller, busy, saving = busy, onCreated }: {
  readonly workId: string; readonly actorId: string; readonly controller: StudioWorkSessionController;
  readonly busy: boolean; readonly saving?: boolean; readonly onCreated: () => void;
}) {
  const bt = useBilingual("StudioWorkSessionComposer");
  const [title, setTitle, titleStorageError] = useStudioSessionFormDraft(JSON.stringify(["studio-session-title", actorId, workId]), 160);
  const [purpose, setPurpose, purposeStorageError] = useStudioSessionFormDraft(JSON.stringify(["studio-session-purpose", actorId, workId]), 1000);
  const [kind, setKind] = useState<StudioWorkSessionCreate["kind"]>("review");
  const [reviewId, setReviewId] = useState(""), [invitees, setInvitees] = useState<readonly string[]>([]);
  const [choices, setChoices] = useState<StudioVirtualSpaceReviewChoices | null>(null), [attempt, retry] = useState(0);
  const roster = useStudioReviewRoster({ workId, actorId, enabled: true, autoStart: true });
  useEffect(() => {
    let alive = true; const revision = getAuthSessionRevision(); setChoices(null);
    void listStudioVirtualSpaceReviewSubjects(workId).then((value) => {
      if (alive && revision === getAuthSessionRevision()) setChoices(value);
    }, () => { if (alive) setChoices({ ok: false, reason: "unavailable" }); });
    return () => { alive = false; };
  }, [workId, actorId, attempt]);
  const choice = choices?.ok ? choices.choices.find((item) => item.subject.reviewId === reviewId) : null;
  const members = roster.members?.filter((item) => item.userId !== actorId) ?? [];
  return <form className="space-y-3 rounded-xl border border-line p-4" onSubmit={(event) => {
    event.preventDefault();
    if (!choice || busy || !title.trim() || !purpose.trim() || invitees.some((id) => !members.some((member) => member.userId === id))) return;
    void controller.create({ title, purpose, kind, input: choice.subject, invitedUserIds: [...invitees] }).then(() => {
      if (controller.getSnapshot().phase === "ready" && controller.getSnapshot().view) { setTitle(""); setPurpose(""); onCreated(); }
    });
  }}>
    <h3 className="font-semibold">{bt("새 작업 세션", "New work session")}</h3>
    <p className="text-sm text-fg-2">{bt("기존 고정 검수본과 실제 팀원으로 초안을 저장해요. 참여, 작업 시작, 미디어 사용은 각각 따로 해요.", "Save a draft with an existing pinned review and actual teammates. Joining, starting and using media are separate actions.")}</p>
    {titleStorageError || purposeStorageError ? <p role="status" className="text-sm">{bt("탭 복구용 저장을 쓸 수 없어요. 입력한 내용은 지금 화면에만 남으니 닫기 전에 복사하세요.", "Tab recovery storage is unavailable. Copy your text before closing this view.")}</p> : null}
    <fieldset disabled={saving} className="space-y-3">
      <label className="block text-sm">{bt("세션 제목", "Session title")}<input required className={control} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="block text-sm">{bt("이번 작업의 목적", "Purpose")}<textarea required className={`${control} min-h-24 py-2`} maxLength={1000} value={purpose} onChange={(event) => setPurpose(event.target.value)} /></label>
      <label className="block text-sm">{bt("작업 유형", "Session type")}<select className={control} value={kind} onChange={(event) => setKind(event.target.value as StudioWorkSessionCreate["kind"])}>
        <option value="review">{bt("수정 검수", "Revision review")}</option><option value="storyboard">{bt("콘티 검토", "Storyboard review")}</option>
        <option value="reading">{bt("대본 리딩", "Script reading")}</option><option value="material-choice">{bt("소재 후보 검토", "Material candidate review")}</option>
        <option value="scene-review">{bt("3D 렌더 검토", "3D render review")}</option><option value="mentoring">{bt("팀 멘토링", "Team mentoring")}</option>
      </select></label>
      <label className="block text-sm">{bt("같이 확인할 고정 검수본", "Pinned input review")}<select required className={control} value={reviewId} onChange={(event) => setReviewId(event.target.value)}>
        <option value="">{bt("검수본을 선택하세요", "Select a review")}</option>
        {choices?.ok ? choices.choices.map((item) => <option key={item.subject.reviewId} value={item.subject.reviewId}>{item.title} · {item.subject.revisionId}</option>) : null}
      </select></label>
      {!choices ? <p role="status">{bt("검수본을 확인하고 있어요.", "Checking review inputs.")}</p> : !choices.ok || !choices.choices.length ? <p role="status">{bt("사용 가능한 고정 검수본이 없어요. 검수 작업실에서 제출본과 권한을 먼저 확인하세요.", "No available pinned input. Check submissions and access in the review workspace.")}</p> : null}
      <button className={control} type="button" onClick={() => { retry((value) => value + 1); roster.refresh(); }}>{bt("입력본·팀원 다시 확인", "Refresh inputs and teammates")}</button>
      <fieldset className="space-y-1"><legend className="text-sm font-semibold">{bt("초대할 팀원", "Invite teammates")}</legend>
        {members.map((member) => <label className="flex min-h-11 items-center gap-2 text-sm" key={member.userId}>
          <input type="checkbox" checked={invitees.includes(member.userId)} disabled={!invitees.includes(member.userId) && invitees.length >= 23}
            onChange={(event) => setInvitees((value) => event.target.checked ? [...value, member.userId] : value.filter((id) => id !== member.userId))} />
          {member.name} · {member.role}
        </label>)}
        {!roster.members ? <p className="text-sm" role="status">{bt("팀원 권한을 확인하고 있거나 확인할 수 없어요. 팀원은 최신 목록에서만 고를 수 있어요.", "Teammate access is loading or unavailable. Select only from the current verified roster.")}</p> : null}
      </fieldset>
      <button type="submit" className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent" disabled={busy || !choice || !title.trim() || !purpose.trim()}>
        {bt("세션 초안 저장", "Save session draft")}
      </button>
    </fieldset>
  </form>;
}
