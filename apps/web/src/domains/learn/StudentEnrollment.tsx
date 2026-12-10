import { useRef, useState } from "react";

import {
  fetchEducationEnrollment,
  removeEducationStudent,
  type EducationClassMember,
  type EducationEnrollment,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { useEducationConversationActor, useEducationConversationRequestScope } from "./education-conversation-scope";

const action = buttonClass({ variant: "outline", className: "min-h-11 min-w-11" });

export function EnrollmentSummary({ institutionId }: { readonly institutionId: string }) {
  const bt = useBilingual("EducationInstitutionPanel");
  const { request, isCurrent } = useEducationConversationRequestScope(useEducationConversationActor());
  const [summary, setSummary] = useState<EducationEnrollment | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  async function refresh() {
    if (state === "loading" || !isCurrent()) return;
    const operation = request();
    setSummary(null);
    setState("loading");
    try {
      const result = await fetchEducationEnrollment(institutionId, operation.signal);
      if (!isCurrent()) return;
      if (result.institutionId !== institutionId || result.memberships < result.students
        || [result.students, result.memberships, result.recordedSeats].some((v) => !Number.isSafeInteger(v) || v < 0)) {
        throw new Error();
      }
      setSummary(result);
      setState("idle");
    } catch {
      if (isCurrent()) setState("error");
    } finally {
      operation.release();
    }
  }

  return <div className="space-y-2 break-keep rounded-xl border border-line bg-panel p-3 text-sm text-fg">
    <button type="button" className={action} disabled={state === "loading"} onClick={() => void refresh()}>
      {state === "loading" ? bt("확인 중…", "Checking…") : state === "error" ? bt("다시 확인", "Retry")
        : summary ? bt("재학 현황 새로고침", "Refresh enrollment") : bt("기관 재학 현황 확인", "Check enrollment")}
    </button>
    {state === "error" && <p role="alert">{bt("재학 현황을 확인하지 못했어요.", "Could not check enrollment.")}</p>}
    {summary && <div role="status" className="space-y-1">
      <strong>{bt(`재학생 ${summary.students}명 · 장부 ${summary.recordedSeats}석`,
        `${summary.students} students · ${summary.recordedSeats} recorded seats`)}</strong>
      <p>{bt(`반별 등록 합계 ${summary.memberships}건. 운영 중인 여러 반에 등록해도 한 명으로 세요.`,
        `${summary.memberships} active enrollments. A student in multiple active classes counts once.`)}</p>
      <p>{bt("장부와 비교하는 조회 기능이에요. 결제나 수강 제한은 발생하지 않아요.",
        "These numbers are for comparison only. They do not trigger billing or restrict access.")}</p>
    </div>}
  </div>;
}

export function RemoveStudent({ member, onRemoved }: {
  readonly member: EducationClassMember;
  readonly onRemoved: (updated: EducationClassMember) => void;
}) {
  const bt = useBilingual("EducationInstitutionPanel");
  const { request, isCurrent } = useEducationConversationRequestScope(useEducationConversationActor());
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "error">("idle");
  const running = useRef(false);
  if (!member.canRemove || member.status !== "active" || member.role !== "student") return null;

  async function confirm() {
    if (!isCurrent() || state !== "confirm" || running.current) return;
    running.current = true;
    setState("busy");
    const operation = request();
    try {
      const { member: updated } = await removeEducationStudent(member, operation.signal);
      if (!isCurrent()) return;
      if (updated.id !== member.id || updated.classId !== member.classId || updated.userId !== member.userId
        || updated.role !== "student" || updated.status !== "removed") throw new Error();
      onRemoved(updated);
    } catch {
      if (isCurrent()) setState("error");
    } finally {
      operation.release();
      running.current = false;
    }
  }

  return <div className="mt-2 flex flex-wrap items-center gap-2 break-keep text-sm text-fg">
    {state === "error" && <p role="alert">{bt("제외 여부를 확인할 수 없어요. 구성원을 다시 불러오세요.",
      "Could not confirm removal. Reload the roster.")}</p>}
    {state === "idle" && <button type="button" className={action} onClick={() => setState("confirm")}
      aria-label={bt(`${member.userId} 학생 반에서 제외`, `Remove ${member.userId} from class`)}>
      {bt("반에서 제외", "Remove from class")}
    </button>}
    {(state === "confirm" || state === "busy") && <>
      <p className="w-full"><strong className="break-all">{member.userId}</strong>
        {bt(" 학생을 이 반에서 제외할까요? 기존 과제와 원고는 유지돼요. 유효한 초대 코드를 쓰거나 연결된 LMS 강좌를 열면 다시 참여할 수 있어요. 재참여를 막으려면 초대 코드와 LMS 등록도 확인하세요.",
          " will lose access to this class. Existing work is retained. A valid invite or opening the linked LMS course can restore access. To prevent rejoining, check active invites and LMS enrollment too.")}</p>
      <button type="button" className={action} disabled={state === "busy"} onClick={() => void confirm()}>
        {bt("제외 확정", "Confirm removal")}
      </button>
      <button type="button" className={action} disabled={state === "busy"} onClick={() => setState("idle")}>
        {bt("유지", "Keep")}
      </button>
    </>}
  </div>;
}
