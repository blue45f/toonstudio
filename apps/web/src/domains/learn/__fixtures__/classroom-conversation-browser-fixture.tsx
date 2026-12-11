/** DEV loopback 전용. 제품 UI·CSS·인증 상태는 실제 구현, HTTP 응답만 명시적 fixture다. */
import { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ClassroomConversationMessage, ClassroomConversationSummary } from "@toonstudio/contracts/classroom-conversation";

import { getAuthUserId, persistSession } from "@/domains/auth/public/session/auth-session-state";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n-core";
import { useTheme } from "@/shared/lib/theme";
import { EducationConversationSection } from "../EducationConversationSection";
import { EducationConversationShareDialog } from "../EducationConversationShareDialog";
import { getEducationConversationActor, useEducationConversationActor } from "../education-conversation-scope";
import { SentencePractice } from "../SentencePractice";
import { EnrollmentSummary, RemoveStudent } from "../StudentEnrollment";
import { StudentInviteManager } from "../StudentInviteManager";

import "../learning.css";
import "../learning-home-classroom.css";

type FixtureActor = "student" | "teacher" | "other-student";
const accounts = {
  student: { id: "browser-student", name: "검증 학생" },
  teacher: { id: "browser-teacher", name: "검증 교사" },
  "other-student": { id: "browser-other-student", name: "다른 검증 학생" },
} as const;
const messages: readonly ClassroomConversationMessage[] = [
  { id: "selected-question", role: "user", speaker: "검증 학생", content: "이 질문만 교실에 공유합니다.\n긴 문장이 화면 밖으로 나가지 않고 원래 줄바꿈도 보존되는지 확인합니다." },
  { id: "selected-answer", role: "assistant", speaker: "연출 코치", content: "원하는 시점과 인물의 감정을 함께 설명해 보세요.\n긴참조이름_" + "장면구성".repeat(28) },
];
const receipts: { readonly actorId: string | null; readonly conversationId: string }[] = [];

async function switchActor(actor: FixtureActor): Promise<void> {
  const response = await fetch("/__classroom-conversation-fixture/session", {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ actor }),
  });
  if (!response.ok) throw new Error("교실 UI 검증 계정을 전환하지 못했어요.");
  persistSession({ user: { ...accounts[actor], role: "user" }, token: null });
  if (getAuthUserId() !== accounts[actor].id) throw new Error("실제 인증 상태에 검증 계정이 반영되지 않았어요.");
}

function actorIdFromSnapshot(snapshot: string): string | null {
  const value: unknown = JSON.parse(snapshot);
  const actorId: unknown = Array.isArray(value) ? value[0] : undefined;
  if (actorId !== null && typeof actorId !== "string") throw new Error("실제 교실 인증 구독 값이 올바르지 않아요.");
  return actorId;
}

declare global {
  interface Window {
    classroomConversationBrowserFixture?: {
      readonly switchActor: typeof switchActor;
      readonly receipts: () => readonly { readonly actorId: string | null; readonly conversationId: string }[];
      readonly authState: () => { readonly userId: string | null; readonly actor: string };
    };
  }
}

function TeacherInviteFixture() {
  const [removed, setRemoved] = useState(false);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 min-w-11" })}
      aria-controls="student-invite-fixture" aria-expanded={open} onClick={() => setOpen(!open)}>
      학생 초대 검증
    </button>
    <div id="student-invite-fixture" className="learn-page [word-break:keep-all]" hidden={!open}>
      {open && <>
        <StudentInviteManager classId="browser-classroom" />
        <EnrollmentSummary key={String(removed)} institutionId="browser-school" />
        {!removed && <RemoveStudent member={{
          id: "enrolled-one", classId: "browser-classroom", userId: "browser-student",
          joinedAt: "2026-12-10T00:00:00.000Z", role: "student", roleLabel: "학생", status: "active", canRemove: true,
        }} onRemoved={() => setRemoved(true)} />}
      </>}
    </div>
  </>;
}

export function ClassroomConversationBrowserFixture() {
  // 구독 결과를 렌더 데이터로 사용해 Compiler가 별도의 전역 getter 값을 캐시하지 않게 한다.
  const actor = useEducationConversationActor();
  const actorId = actorIdFromSnapshot(actor);
  const [sharingActor, setSharingActor] = useState<string | null>(null);
  const [receiptCount, setReceiptCount] = useState(0);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => setSharingActor(null), []);
  const canAccess = useCallback(() => getAuthUserId() === sharingActor, [sharingActor]);
  const onShared = useCallback((conversation: ClassroomConversationSummary) => {
    receipts.push({ actorId: getAuthUserId(), conversationId: conversation.id });
    setReceiptCount(receipts.length);
  }, []);
  return <main className="mx-auto min-w-0 max-w-3xl p-4 text-fg [word-break:keep-all]" data-testid="classroom-conversation-fixture" data-auth-scope={actor}>
    <h1 className="text-xl font-semibold">교실 대화 공유 화면 검증</h1>
    <p className="my-3 text-sm leading-6 text-fg-2">실제 제품 컴포넌트와 인증 상태를 사용합니다. 이 화면의 학교·계정·대화와 API 응답은 브라우저 검증 fixture이며 운영 서버·PostgreSQL 검증 결과가 아닙니다.</p>
    <nav aria-label="검증 계정 선택" className="flex flex-wrap gap-2">
      {(["student", "teacher", "other-student"] as const).map((actor) => <button key={actor} type="button"
        className={buttonClass({ variant: "outline", className: "min-h-11 min-w-11" })}
        aria-pressed={actorId === accounts[actor].id}
        onClick={() => { void switchActor(actor).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "계정 전환 오류")); }}>
        {actor === "student" ? "학생 계정" : actor === "teacher" ? "교사 계정" : "다른 학생 계정"}
      </button>)}
    </nav>
    <p className="my-3 text-sm" data-testid="fixture-actor">현재 계정: {actorId}</p>
    <section aria-labelledby="fixture-selected-title" className="space-y-3 rounded-xl border border-line bg-panel p-3">
      <h2 id="fixture-selected-title" className="font-semibold">선택한 대화 사본</h2>
      <p className="text-sm text-fg-2">대화 2개를 직접 고른 상황입니다. 공유 창에서 실제 미리보기와 동의를 확인합니다.</p>
      <button type="button" className={buttonClass({ className: "min-h-11 min-w-11" })}
        disabled={actorId !== accounts.student.id} onClick={() => setSharingActor(actorId)}>선택한 대화 공유 창 열기</button>
    </section>
    <h2 className="mt-5 font-semibold">교실 공유함</h2>
    <h3 className="mt-2 text-sm text-fg-2">연출 탐구반</h3>
    <EducationConversationSection classId="browser-classroom" />
    <output className="text-sm text-fg-2" aria-label="공유 완료 콜백 횟수" data-testid="fixture-shared-count">{receiptCount}</output>
    <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 min-w-11" })}
      aria-controls="sentence-practice-fixture" aria-expanded={practiceOpen} onClick={() => setPracticeOpen(!practiceOpen)}>
      문장 연습 검증
    </button>
    <div id="sentence-practice-fixture" className="learn-page learn-home-page" hidden={!practiceOpen}>
      {practiceOpen && <SentencePractice />}
    </div>
    {actorId === accounts.teacher.id && <TeacherInviteFixture />}
    {error ? <p role="alert">{error}</p> : null}
    {sharingActor ? <EducationConversationShareDialog messages={messages} title="장면 구성 질문"
      onClose={close} onShared={onShared} canAccess={canAccess} /> : null}
  </main>;
}

if (!import.meta.env.DEV || !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
  || location.pathname !== "/__classroom-conversation-browser") {
  throw new Error("교실 브라우저 fixture는 로컬 개발 검증에서만 열 수 있어요.");
}
const requestedTheme = new URLSearchParams(location.search).get("theme");
if (requestedTheme !== "light" && requestedTheme !== "dark" && requestedTheme !== "contrast") throw new Error("검증할 화면 테마가 필요해요.");
useI18n.getState().setLang("ko");
useTheme.getState().setPreference(requestedTheme);
await switchActor("student");
window.classroomConversationBrowserFixture = {
  switchActor,
  receipts: () => receipts.map((receipt) => ({ ...receipt })),
  authState: () => ({ userId: getAuthUserId(), actor: getEducationConversationActor() }),
};
const root = document.getElementById("root");
if (!root) throw new Error("교실 브라우저 fixture의 루트를 찾지 못했어요.");
createRoot(root).render(<ClassroomConversationBrowserFixture />);
