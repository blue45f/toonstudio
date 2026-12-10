import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  createEducationClassInvite, fetchEducationClassInvites, issueStudentInvites, revokeClassInvite,
  type EducationClassInvite, type StudentInvite,
} from "@/platform/education-client";
import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useEducationConversationActor, useEducationConversationRequestScope } from "./education-conversation-scope";

const outline = buttonClass({ variant: "outline", className: "min-h-11 min-w-11" });
const primary = buttonClass({ variant: "solid", className: "min-h-11 min-w-11" });

export function StudentInviteManager({ classId }: { readonly classId: string }) {
  const actor = useEducationConversationActor();
  return <InviteTools key={JSON.stringify([actor, classId])} classId={classId} actor={actor} />;
}

function InviteTools({ classId, actor }: { readonly classId: string; readonly actor: string }) {
  const bt = useBilingual("EducationInstitutionPanel");
  const { isCurrent, request } = useEducationConversationRequestScope(actor);
  const [rows, setRows] = useState<readonly EducationClassInvite[]>([]);
  const [issued, setIssued] = useState<readonly StudentInvite[]>([]);
  const [batch, setBatch] = useState(false);
  const [count, setCount] = useState("10");
  const [teacher, setTeacher] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  useEffect(() => {
    let live = true;
    void fetchEducationClassInvites(classId).then(({ items }) => {
      if (live && isCurrent()) {
        setRows(items.filter((item) => item.classId === classId));
        setLoadedAt(Date.now());
        setReady(true);
      }
    }).catch(() => { if (live && isCurrent()) setError(true); });
    return () => { live = false; };
  }, [classId, isCurrent, reload]);

  async function submit(id?: string) {
    if (!ready || running.current || !isCurrent()) return;
    running.current = true;
    setBusy(true);
    setError(false);
    const operation = request();
    try {
      if (id) {
        const { invite } = await revokeClassInvite(classId, id, operation.signal);
        if (!isCurrent()) return;
        if (invite.id !== id || invite.classId !== classId || !invite.revokedAt) throw new Error();
        setRows((all) => all.map((item) => item.id === id ? invite : item));
        setIssued((all) => all.filter((item) => item.invite.id !== id));
      } else {
        const items = batch ? (await issueStudentInvites(classId, Number(count), operation.signal)).items
          : [await createEducationClassInvite(classId, { role: teacher ? "instructor" : "student" })];
        if (!isCurrent()) return;
        if (items.length !== (batch ? Number(count) : 1) || items.some(({ invite, code }) =>
          invite.classId !== classId || !/^[A-Z0-9]{12}$/u.test(code)
          || (batch && (invite.maxUses !== 1 || invite.role !== "student")))) throw new Error();
        setRows((all) => [...items.map((entry) => entry.invite), ...all]);
        setIssued(items);
      }
      setConfirm("");
    } catch {
      if (isCurrent()) setError(true);
    } finally {
      operation.release();
      running.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  function saveCodes() {
    if (!isCurrent() || !issued.length || busy) return;
    const text = issued.map(({ code, invite }) => `${rows.findIndex((row) => row.id === invite.id) + 1}\t${code}\t${invite.id}`).join("\n");
    setError(!downloadTextFile("student-invites.txt", text, "text/plain;charset=utf-8"));
  }
  const label = bt("초대 코드 만들기", "Create invite code");
  return <section aria-label={bt("반 초대", "Class invites")} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3 text-sm text-fg">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={outline} disabled={busy} aria-pressed={!batch} onClick={() => setBatch(false)}>{bt("공용 코드", "Shared code")}</button>
      <button type="button" className={outline} disabled={busy} aria-pressed={batch} onClick={() => setBatch(true)}>{bt("학생별 코드", "Individual codes")}</button>
    </div>
    {!ready && !error && <p role="status">{bt("초대 목록을 확인하고 있어요.", "Checking invites…")}</p>}
    {ready && <form className="flex flex-wrap items-end gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(); }}>
      {batch ? <>
        <p className="w-full">{bt("한 명당 하나씩, 최대 50명까지 발급해요. 학생은 로그인한 뒤 코드를 입력해요.", "Issue one code per student, up to 50. Students enter the code after signing in.")}</p>
        <label className="grid gap-1">{bt("학생 수", "Students")}
          <input className="min-h-11 w-28 rounded-lg border border-line bg-canvas px-3 text-fg" type="number" required min={1} max={50}
            disabled={busy} value={count} onChange={(event) => setCount(event.currentTarget.value)} /></label>
      </> : <label className="grid gap-1">{bt("초대할 역할", "Role to invite")}
        <select className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-fg" disabled={busy}
          value={teacher ? "instructor" : "student"} onChange={(event) => setTeacher(event.currentTarget.value === "instructor")}>
          <option value="student">{bt("학생", "Student")}</option>
          <option value="instructor">{bt("강사", "Instructor")}</option>
        </select></label>}
      <button type="submit" className={primary} disabled={busy || issued.length > 0}>{batch ? bt("일회용 코드 발급", "Issue one-time codes") : label}</button>
    </form>}
    {error && <div role="alert">{bt("처리하지 못했어요. 발급 내역을 확인해 주세요.", "Could not complete the request. Check your invites.")}
      {!ready && <button type="button" className={outline} onClick={() => { setError(false); setReload((value) => value + 1); }}>{bt("다시 시도", "Retry")}</button>}</div>}
    {issued.length > 0 && <div className="space-y-2">
      <p role="status">{bt("지금만 볼 수 있어요. 번호·코드·발급 ID 순으로 저장되며, 취소할 때는 발급 ID를 확인하세요.", "Save now. Each line contains the number, code and invite ID. Check the ID before revoking.")}</p>
      <div className="flex flex-wrap gap-2">
        <button className={outline} disabled={busy} type="button" onClick={saveCodes}>{bt("코드 TXT 저장", "Save codes as TXT")}</button>
        <button className={outline} disabled={busy} type="button" onClick={() => setIssued([])}>{bt("코드 숨기기", "Hide codes")}</button>
      </div>
    </div>}
    {rows.length > 0 && <ol className="max-h-80 space-y-2 overflow-y-auto">
      {rows.map((row, index) => {
        const code = issued.find((item) => item.invite.id === row.id)?.code;
        const usable = !row.revokedAt && row.usedCount < row.maxUses && Date.parse(row.expiresAt) > loadedAt;
        return <li key={row.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
          <span>{index + 1}. {row.roleLabel} · {row.usedCount}/{row.maxUses} · {bt("만료", "Expires")} {row.expiresAt.slice(0, 10)}</span>
          <span className="basis-full break-all font-mono text-xs">{bt("발급 ID", "Invite ID")} {row.id}</span>
          {row.revokedAt && <span>{bt("취소됨", "Revoked")}</span>}
          {code && <span className="basis-full font-mono">{bt("초대 코드", "Invite code")}: {code}</span>}
          {confirm === row.id ? <>
            <button type="button" className={primary} disabled={busy} onClick={() => void submit(row.id)}>{bt("취소 확정", "Confirm revocation")}</button>
            <button type="button" className={outline} disabled={busy} onClick={() => setConfirm("")}>{bt("유지", "Keep")}</button>
          </> : usable && <button type="button" className={outline} disabled={busy}
            aria-label={bt(`${index + 1}번 코드 취소`, `Revoke code ${index + 1}`)} onClick={() => setConfirm(row.id)}>{bt("코드 취소", "Revoke")}</button>}
        </li>;
      })}
    </ol>}
  </section>;
}
