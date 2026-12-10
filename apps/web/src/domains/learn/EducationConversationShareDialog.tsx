import * as Dialog from "@radix-ui/react-dialog";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  CLASSROOM_CONVERSATION_CONSENT_VERSION, CLASSROOM_CONVERSATION_MAX_TITLE, parseClassroomConversationCreateInput,
  parseClassroomConversationMessages, type ClassroomConversationCreateInput, type ClassroomConversationMessage,
  type ClassroomConversationSummary,
} from "@toonstudio/contracts/classroom-conversation";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { fetchMyEducationClasses, shareEducationConversation } from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { EducationConversationMessages } from "./EducationConversationMessages";
import { useEducationConversationActor, useEducationConversationRequestScope } from "./education-conversation-scope";

export interface EducationConversationShareDialogProps {
  readonly messages: readonly ClassroomConversationMessage[];
  readonly title?: string;
  readonly onClose: () => void;
  readonly onShared?: (conversation: ClassroomConversationSummary) => void;
  readonly canAccess?: () => boolean;
}

type ClassChoice = Awaited<ReturnType<typeof fetchMyEducationClasses>>["items"][number];
const inputClass = "min-h-11 w-full rounded-lg border border-line bg-panel px-3 py-2 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

export function EducationConversationShareDialog(props: EducationConversationShareDialogProps) {
  const { onClose } = props;
  const actor = useEducationConversationActor();
  const [openedActor] = useState(actor);
  const allowed = actor === openedActor && Boolean(getAuthUserId()) && (props.canAccess?.() ?? true);
  useEffect(() => { if (!allowed) onClose(); }, [allowed, onClose]);
  const selected = parseClassroomConversationMessages(props.messages);
  const selectionKey = selected.ok ? JSON.stringify(selected.value) : "invalid";
  if (!allowed) return null;
  return <ShareDialogScope key={`${actor}:${selectionKey}`} {...props} actor={actor} />;
}

function ShareDialogScope({ actor, messages, title: initialTitle, onClose, onShared, canAccess }: EducationConversationShareDialogProps & { readonly actor: string }) {
  const bt = useBilingual("EducationConversationSharing");
  const id = useId();
  const { isCurrent: scopeIsCurrent, request } = useEducationConversationRequestScope(actor);
  const isCurrent = useCallback(() => scopeIsCurrent() && (canAccess?.() ?? true), [scopeIsCurrent, canAccess]);
  const [classes, setClasses] = useState<readonly ClassChoice[]>([]);
  const [classId, setClassId] = useState("");
  const [title, setTitle] = useState(initialTitle && initialTitle.length <= CLASSROOM_CONVERSATION_MAX_TITLE ? initialTitle : bt("선택한 대화", "Selected conversation"));
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<ClassroomConversationSummary | null>(null);
  const [reload, setReload] = useState(0);
  const attempt = useRef<{ classId: string; input: ClassroomConversationCreateInput } | null>(null);
  const submissionInFlight = useRef(false);
  const selected = parseClassroomConversationMessages(messages);

  useEffect(() => {
    const operation = request();
    let current = true;
    setLoading(true);
    setError(null);
    if (!isCurrent()) { operation.release(); return undefined; }
    void fetchMyEducationClasses(operation.signal).then((result) => {
      if (current && isCurrent()) setClasses(result.items.filter((item) => item.role === "student" && item.class.status === "active"));
    }).catch(() => {
      if (current && isCurrent()) setError(bt("참여 중인 반을 불러오지 못했어요.", "Could not load your classes."));
    }).finally(() => {
      operation.release();
      if (current && isCurrent()) setLoading(false);
    });
    return () => { current = false; };
  }, [bt, isCurrent, reload, request]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isCurrent() || !getAuthUserId() || submissionInFlight.current || saved) return;
    const parsed = attempt.current ? { ok: true as const, value: attempt.current.input } : parseClassroomConversationCreateInput({
      requestId: crypto.randomUUID(), title, messages, consent, consentVersion: CLASSROOM_CONVERSATION_CONSENT_VERSION,
    });
    if (!parsed.ok) { setError(parsed.error); return; }
    if (!classId || !classes.some((choice) => choice.class.id === classId)) {
      setError(bt("참여 중인 반을 골라 주세요.", "Choose a class you have joined.")); return;
    }
    const submission = attempt.current ?? { classId, input: parsed.value };
    attempt.current = submission;
    submissionInFlight.current = true;
    setAttempted(true);
    setBusy(true);
    setError(null);
    const operation = request();
    let result: ClassroomConversationSummary | null = null;
    try {
      const response = await shareEducationConversation(submission.classId, submission.input, operation.signal);
      if (isCurrent()) { result = response.conversation; setSaved(response.conversation); }
    } catch (cause) {
      if (isCurrent()) setError(cause instanceof Error ? cause.message : bt("공유를 확인하지 못했어요. 같은 요청으로 다시 확인할 수 있어요.", "Sharing could not be confirmed. Retry to check the same request."));
    } finally {
      operation.release();
      submissionInFlight.current = false;
      if (isCurrent()) setBusy(false);
    }
    if (result && isCurrent()) onShared?.(result);
  }

  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-[71] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-fg shadow-xl [word-break:keep-all]">
        <Dialog.Title className="text-lg font-semibold">{bt("선택한 대화를 교사에게 공유", "Share selected conversation with your teacher")}</Dialog.Title>
        <Dialog.Description className="my-2 text-sm text-fg-2">{bt("아래에서 고른 대화 사본만 해당 반의 교사·기관 관리자에게 제출해요. 공유한 사본의 검토 결과는 반 화면에서 확인하고 공유를 철회할 수 있어요.", "Only the selected copy below is sent to the class instructors and institution administrator. Review decisions and withdrawal are available in the classroom.")}</Dialog.Description>
        <form onSubmit={(event) => { void submit(event); }} className="grid min-w-0 gap-3">
          <label htmlFor={`${id}-class`} className="grid gap-1 text-sm">{bt("받을 반", "Recipient class")}
            <div className="relative">
              <select id={`${id}-class`} data-select-native className={`${inputClass} appearance-none bg-none pr-10`} value={classId} disabled={loading || attempted} required onChange={(event) => { setClassId(event.target.value); setConsent(false); }}>
                <option value="">{bt("반을 골라 주세요", "Choose a class")}</option>
                {classes.map((choice) => <option key={choice.class.id} value={choice.class.id}>{choice.institutionName} · {choice.class.name}</option>)}
              </select>
              <svg aria-hidden="true" focusable="false" className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
          </label>
          {loading ? <p role="status">{bt("반을 불러오는 중…", "Loading classes…")}</p> : classes.length === 0 ? <p className="text-sm">{bt("참여 중인 학생 반이 없어요. 반 초대 코드로 참여한 뒤 다시 열어 주세요.", "Join a class as a student with its invitation code, then open this form again.")}</p> : null}
          <label htmlFor={`${id}-title`} className="grid gap-1 text-sm">{bt("공유 제목", "Submission title")}
            <input id={`${id}-title`} className={inputClass} value={title} maxLength={CLASSROOM_CONVERSATION_MAX_TITLE} minLength={2} required disabled={attempted} onChange={(event) => { setTitle(event.target.value); setConsent(false); }} />
          </label>
          {selected.ok ? <EducationConversationMessages messages={selected.value} /> : <p role="alert">{selected.error}</p>}
          <label className="flex min-h-11 items-start gap-2 rounded-xl border border-line bg-raised p-3 text-sm">
            <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={consent} disabled={attempted} onChange={(event) => setConsent(event.target.checked)} />
            <span>{bt("선택한 대화 사본을 이 반의 교사·기관 관리자에게 공유하는 데 동의해요. 철회하면 서버에 저장한 대화 내용이 삭제돼요.", "I agree to share this selected copy with this class's instructors and institution administrator. Withdrawing deletes the stored conversation content.")}</span>
          </label>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          {saved ? <p role="status" className="text-sm">{bt("선택한 대화 사본을 제출했어요. 반 화면에서 검토 결과와 철회 기능을 확인하세요.", "Your selected copy was submitted. Review status and withdrawal are available in the classroom.")}</p> : null}
          <div className="flex flex-wrap gap-2">
            {!saved ? <button type="submit" className={buttonClass({ className: "min-h-11" })} disabled={busy || loading || !consent || !classId || !selected.ok}>{busy ? bt("확인 중…", "Checking…") : attempted ? bt("같은 공유 요청 다시 확인", "Retry this sharing request") : bt("선택한 대화 공유", "Share selected conversation")}</button> : null}
            {!attempted && !loading && error ? <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => setReload((value) => value + 1)}>{bt("반 다시 불러오기", "Reload classes")}</button> : null}
            <Dialog.Close className={buttonClass({ variant: "outline", className: "min-h-11" })}>{bt("닫기", "Close")}</Dialog.Close>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
