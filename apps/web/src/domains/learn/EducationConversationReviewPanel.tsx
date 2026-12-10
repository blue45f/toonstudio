import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CLASSROOM_CONVERSATION_MAX_REASON, parseClassroomConversationReviewInput, type ClassroomConversationDetail, type ClassroomConversationStatus, type ClassroomConversationSummary, type ClassroomConversationViewerRole } from "@toonstudio/contracts/classroom-conversation";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { fetchEducationConversation, fetchEducationConversations, reviewEducationConversation, revokeEducationConversation } from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { EducationConversationMessages } from "./EducationConversationMessages";
import { useEducationConversationRequestScope } from "./education-conversation-scope";

const controlClass = buttonClass({ variant: "outline", className: "min-h-11" });

export function EducationConversationReviewPanel({ classId, actor }: { readonly classId: string; readonly actor: string }) {
  const bt = useBilingual("EducationConversationSharing");
  const id = useId();
  const { isCurrent, request } = useEducationConversationRequestScope(actor);
  const sequence = useRef(0);
  const writing = useRef(false);
  const [rows, setRows] = useState<readonly ClassroomConversationSummary[]>([]);
  const [role, setRole] = useState<ClassroomConversationViewerRole | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClassroomConversationDetail | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const statusLabel = (status: ClassroomConversationStatus) => ({
    pending: bt("검토 대기", "Awaiting review"), approved: bt("승인", "Approved"),
    rejected: bt("반려", "Returned"), revoked: bt("공유 철회", "Withdrawn"),
  })[status];

  const refresh = useCallback(async (nextCursor?: string, previousRole?: ClassroomConversationViewerRole | null) => {
    if (!isCurrent() || writing.current || document.visibilityState === "hidden") return;
    const ticket = ++sequence.current;
    const operation = request();
    setBusy(true); setError(null); setDetail(null); setReason(""); setNotice(null);
    if (!nextCursor) { setRows([]); setRole(null); setCursor(null); }
    try {
      let result = await fetchEducationConversations(classId, nextCursor, operation.signal);
      if (!isCurrent() || sequence.current !== ticket) return;
      // 권한이 바뀌면 이전 역할의 목록과 커서를 모두 버린 뒤 처음부터 다시 읽는다.
      const append = Boolean(nextCursor) && previousRole === result.role;
      if (nextCursor && !append) {
        setRows([]); setRole(null); setCursor(null);
        result = await fetchEducationConversations(classId, undefined, operation.signal);
      }
      if (isCurrent() && sequence.current === ticket) {
        const items = result.items;
        setRows((previous) => append ? [...previous.filter((row) => !items.some((item) => item.id === row.id)), ...items] : items);
        setRole(result.role); setCursor(result.nextCursor);
      }
    } catch (cause) {
      if (isCurrent() && sequence.current === ticket) {
        setRows([]); setRole(null); setCursor(null);
        setError(cause instanceof Error ? cause.message : bt("대화 공유 목록을 불러오지 못했어요.", "Could not load conversation submissions."));
      }
    } finally {
      operation.release();
      if (isCurrent() && sequence.current === ticket) setBusy(false);
    }
  }, [bt, classId, isCurrent, request]);

  useEffect(() => {
    void refresh();
    const clear = () => {
      sequence.current += 1;
      setRows([]); setDetail(null); setRole(null); setCursor(null); setReason(""); setNotice(null); setError(null); setBusy(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") clear();
      else void refresh();
    };
    const onFocus = () => { void refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      sequence.current += 1;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  async function open(row: ClassroomConversationSummary) {
    if (!isCurrent() || writing.current || row.status === "revoked") return;
    const ticket = ++sequence.current;
    const operation = request();
    setBusy(true); setError(null); setNotice(null); setDetail(null);
    try {
      const result = await fetchEducationConversation(classId, row.id, operation.signal);
      if (isCurrent() && sequence.current === ticket) { setDetail(result.conversation); setReason(result.conversation.reviewReason); }
    } catch (cause) {
      if (isCurrent() && sequence.current === ticket) {
        setRows([]); setRole(null); setCursor(null);
        setError(cause instanceof Error ? cause.message : bt("공유 대화를 볼 수 없어요. 권한과 동의 상태를 다시 확인해 주세요.", "This submission is unavailable. Check your access and consent state."));
      }
    } finally {
      operation.release();
      if (isCurrent() && sequence.current === ticket) setBusy(false);
    }
  }

  async function change(action: "approved" | "rejected" | "revoke") {
    const current = detail;
    if (!current || !isCurrent() || writing.current) return;
    const input = action === "revoke" ? null : parseClassroomConversationReviewInput({ revision: current.revision, status: action, reason });
    if (input && !input.ok) { setError(input.error); return; }
    const ticket = ++sequence.current;
    writing.current = true;
    const operation = request();
    setBusy(true); setError(null); setNotice(null); setDetail(null);
    try {
      const result = action === "revoke"
        ? await revokeEducationConversation(classId, current.id, operation.signal)
        : input?.ok ? await reviewEducationConversation(classId, current.id, input.value, operation.signal) : null;
      if (result && isCurrent() && sequence.current === ticket) {
        const { id: changedId, status, revision, title, messageCount, reviewReason, reviewedBy, reviewedAt, revokedAt, updatedAt } = result.conversation;
        setRows((previous) => previous.map((row) => row.id === changedId
          ? { ...row, status, revision, title, messageCount, reviewReason, reviewedBy, reviewedAt, revokedAt, updatedAt }
          : row));
        setReason("");
        setNotice(action === "revoke" ? bt("공유를 철회하고 서버의 대화 내용을 삭제했어요.", "Sharing was withdrawn and the stored content deleted.") : bt("검토 결과를 저장했어요.", "Review decision saved."));
      }
    } catch (cause) {
      if (isCurrent() && sequence.current === ticket) {
        setRows([]); setRole(null); setCursor(null);
        setError(cause instanceof Error ? cause.message : bt("결과를 저장하지 못했어요. 목록을 다시 불러와 주세요.", "Could not save the decision. Reload the list."));
      }
    } finally {
      operation.release(); writing.current = false;
      if (isCurrent() && sequence.current === ticket) setBusy(false);
      else if (isCurrent() && document.visibilityState !== "hidden") void refresh();
    }
  }

  return <section className="mt-4 grid min-w-0 gap-3" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`} className="font-semibold">{bt("학생이 선택해 공유한 대화", "Conversations explicitly shared by students")}</h4>
    <p className="text-sm text-fg-2">{bt("교사의 검토는 학생이 제출한 사본에만 적용돼요. 학생이 공유를 철회하거나 반에서 나가면 교사는 해당 사본을 다시 볼 수 없어요.", "Review decisions apply only to submitted copies. Teachers lose access when a student withdraws sharing or leaves the class.")}</p>
    <button type="button" className={`${controlClass} justify-self-start`} disabled={busy} onClick={() => { void refresh(); }}>{bt("공유 목록 새로 불러오기", "Reload submissions")}</button>
    {busy ? <p role="status">{bt("확인 중…", "Checking…")}</p> : null}
    {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    {notice ? <p role="status" className="text-sm">{notice}</p> : null}
    {!busy && !error && rows.length === 0 ? <p className="text-sm">{bt("공유한 대화가 없어요. 캐릭터 대화에서 메시지를 고른 뒤 교실로 제출할 수 있어요.", "No conversations have been shared. Select messages in Character Chat and submit them to the classroom.")}</p> : null}
    <ul className="grid min-w-0 gap-2">
      {rows.map((row) => <li key={row.id} className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3">
        <div className="min-w-0 text-sm"><strong className="[overflow-wrap:anywhere]">{row.status === "revoked" ? bt("철회한 대화", "Withdrawn conversation") : row.title}</strong> · {statusLabel(row.status)}
          {role === "instructor" ? <p id={`${id}-student-${row.id}`} className="text-fg-2 [overflow-wrap:anywhere]">{bt("제출 학생: ", "Submitted by: ")}{row.studentId}</p> : null}
          <p className="text-fg-2">{new Date(row.createdAt).toLocaleString()} · {row.messageCount}{bt("개 메시지", " messages")}</p>
          {row.reviewReason ? <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{bt("검토 사유: ", "Review feedback: ")}{row.reviewReason}</p> : null}
        </div>
        {row.status !== "revoked" ? <button type="button" className={`${controlClass} justify-self-start`} aria-describedby={role === "instructor" ? `${id}-student-${row.id}` : undefined} disabled={busy} onClick={() => { void open(row); }}>{bt("대화 사본 열기", "Open submitted copy")}</button> : null}
      </li>)}
    </ul>
    {cursor ? <button type="button" className={`${controlClass} justify-self-start`} disabled={busy} onClick={() => { void refresh(cursor, role); }}>{bt("이전 공유 더 보기", "Load earlier submissions")}</button> : null}
    {detail ? <section className="grid min-w-0 gap-3 rounded-xl border border-line bg-raised p-3" aria-label={bt("공유 대화 상세", "Submission details")}>
      <h5 className="font-semibold [overflow-wrap:anywhere]">{detail.title}</h5>
      {role === "instructor" ? <p className="text-sm text-fg-2 [overflow-wrap:anywhere]">{bt("제출 학생: ", "Submitted by: ")}{detail.studentId}</p> : null}
      <EducationConversationMessages messages={detail.messages} />
      {detail.studentId === getAuthUserId() ? <button type="button" className={`${controlClass} justify-self-start`} disabled={busy} onClick={() => { void change("revoke"); }}>{bt("공유 철회 및 사본 삭제", "Withdraw and delete this copy")}</button> : null}
      {role === "instructor" && detail.studentId !== getAuthUserId() ? <>
        <label htmlFor={`${id}-reason`} className="grid gap-1 text-sm">{bt("검토 사유 · 반려할 때 필수", "Review feedback · required when returning")}
          <textarea id={`${id}-reason`} value={reason} maxLength={CLASSROOM_CONVERSATION_MAX_REASON} rows={3} className="min-h-24 w-full rounded-lg border border-line bg-panel p-3 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" onChange={(event) => setReason(event.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass({ className: "min-h-11" })} disabled={busy} onClick={() => { void change("approved"); }}>{bt("사본 검토 승인", "Approve submitted copy")}</button>
          <button type="button" className={controlClass} disabled={busy || !reason.trim()} onClick={() => { void change("rejected"); }}>{bt("사유와 함께 반려", "Return with feedback")}</button>
        </div>
      </> : null}
    </section> : null}
  </section>;
}
