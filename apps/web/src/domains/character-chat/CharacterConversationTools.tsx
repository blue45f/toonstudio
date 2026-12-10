import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ClassroomConversationMessage } from "@toonstudio/contracts/classroom-conversation";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { buildCharacterConversationExport } from "./character-chat-conversation";
import { prepareClassroomConversationShare } from "./character-classroom-share";
import { summarizeCharacterConversation } from "./character-chat-summary";
import { useCharacterChatStore } from "./character-chat-store";
import type { CharacterChatProfile, CharacterChatSession } from "./character-chat-types";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

interface ClassroomShareDraft {
  readonly component: typeof import("@/domains/learn/public/conversation-sharing").EducationConversationShareDialog;
  readonly messages: readonly ClassroomConversationMessage[];
  readonly canAccess: () => boolean;
}

export function CharacterConversationTools({
  primary, profiles, session, selectedIds, onSelectionChange, ready, disabled,
}: {
  readonly primary: CharacterChatProfile;
  readonly profiles: readonly CharacterChatProfile[];
  readonly session: CharacterChatSession | undefined;
  readonly selectedIds: readonly string[];
  readonly onSelectionChange: (ids: readonly string[]) => void;
  readonly ready: boolean;
  readonly disabled: boolean;
}) {
  const t = useBilingual("characterChat");
  const locale = useI18n((state) => state.lang);
  const ownerId = useAuthActorId();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const [classroomShare, setClassroomShare] = useState<ClassroomShareDraft | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const lifecycleRef = useRef(0);
  const scope = JSON.stringify([ownerId, session?.id, selectedIds]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const selectedCount = session?.messages.filter((message) => selectedIds.includes(message.id)).length ?? 0;

  useEffect(() => {
    mountedRef.current = true;
    lifecycleRef.current += 1;
    setBusy(false);
    busyRef.current = false;
    setFeedback(null);
    setClassroomShare(null);
    return () => {
      mountedRef.current = false;
      lifecycleRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [scope]);

  const fail = (text: string) => setFeedback({ error: true, text });
  const captureAccess = () => {
    const revision = getAuthSessionRevision();
    const lifecycle = lifecycleRef.current;
    return () => mountedRef.current && lifecycleRef.current === lifecycle
      && getAuthSessionRevision() === revision && (getAuthUserId() ?? null) === ownerId
      && scopeRef.current === scope && useCharacterChatStore.getState().getSession(primary.id)?.id === session?.id;
  };
  const exportSelection = () => {
    if (!session) throw new Error("conversation-missing");
    return buildCharacterConversationExport(session, selectedIds, {
      locale, primaryName: primary.characterName,
      title: t("캐릭터 대화 기록", "Character conversation"),
    });
  };
  const download = () => {
    if (!captureAccess()()) return;
    try {
      const payload = exportSelection();
      const url = URL.createObjectURL(new Blob([payload.markdown], { type: "text/markdown;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "toonstudio-character-conversation.md";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({ error: false, text: t("선택한 대화를 저장했어요.", "Saved the selected conversation.") });
    } catch {
      fail(t("대화를 저장하지 못했어요. 다시 시도해 주세요.", "Could not save the conversation. Please retry."));
    }
  };
  const summarize = async () => {
    if (!ready || !session || selectedCount === 0 || busyRef.current || disabled) return;
    const canAccess = captureAccess();
    if (!canAccess()) return;
    busyRef.current = true;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await summarizeCharacterConversation({
        session, messageIds: selectedIds, profiles, primaryName: primary.characterName, locale, signal: controller.signal,
      });
      if (!canAccess() || controller.signal.aborted || controllerRef.current !== controller) return;
      if (!result.ok) { fail(result.error); return; }
      const saved = useCharacterChatStore.getState().saveConversationSummary(
        primary.id,
        { text: result.text, messageIds: [...selectedIds], createdAt: new Date().toISOString() },
        { expectedOwnerId: ownerId, expectedSessionId: session.id },
      );
      if (!saved) fail(t("계정이나 대화가 바뀌어 요약을 저장하지 않았어요.", "The account or conversation changed; the summary was not saved."));
    } catch {
      if (canAccess() && !controller.signal.aborted && controllerRef.current === controller) {
        fail(t("요약을 만들지 못했어요. 원문은 그대로 보존돼요.", "Could not create a summary. The original conversation is unchanged."));
      }
    } finally {
      if (controllerRef.current === controller) { controllerRef.current = null; busyRef.current = false; setBusy(false); }
    }
  };
  const share = async () => {
    if (busyRef.current || disabled || selectedCount === 0) return;
    const canAccess = captureAccess();
    if (!canAccess()) return;
    const lifecycle = lifecycleRef.current;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const payload = exportSelection();
      if (payload.markdown.length > 10_000) {
        fail(t("보드로 보낼 내용은 10,000자까지예요. 선택을 줄이거나 원문 파일을 저장해 주세요.", "Board drafts support up to 10,000 characters. Select fewer messages or download the original."));
        return;
      }
      const { stageCreationShareDraft } = await import("@/domains/community/public/creation-share");
      if (!canAccess()) return;
      const draft = stageCreationShareDraft({
        source: "conversation", title: payload.title, text: payload.markdown,
      }, ownerId, canAccess);
      if (canAccess()) navigate(draft.url);
    } catch {
      if (canAccess()) fail(t("공유 초안을 준비하지 못했어요. 대화는 그대로 보존돼요.", "Could not prepare a sharing draft. Your conversation is unchanged."));
    } finally {
      if (mountedRef.current && lifecycleRef.current === lifecycle) { busyRef.current = false; setBusy(false); }
    }
  };

  const shareToClassroom = async () => {
    if (busyRef.current || disabled || selectedCount === 0 || !session || ownerId === null) return;
    const canAccess = captureAccess();
    if (!canAccess()) return;
    const payload = prepareClassroomConversationShare(session, selectedIds, {
      primaryName: primary.characterName, readerName: t("나", "Me"),
    });
    if (!payload.ok) {
      fail(locale === "ko" ? payload.error : t(
        "선택한 대화를 확인해 주세요. 원문을 줄이거나 자르지 않았어요.",
        "Check your selection and its size limits. The original messages have not been shortened.",
      ));
      return;
    }
    const lifecycle = lifecycleRef.current;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const { EducationConversationShareDialog } = await import("@/domains/learn/public/conversation-sharing");
      if (!canAccess()) return;
      setClassroomShare({ component: EducationConversationShareDialog, messages: payload.value, canAccess });
    } catch {
      if (canAccess()) fail(t("교실 제출 화면을 열지 못했어요. 대화는 그대로 보존돼요.", "Could not open classroom submission. Your conversation is unchanged."));
    } finally {
      if (mountedRef.current && lifecycleRef.current === lifecycle) { busyRef.current = false; setBusy(false); }
    }
  };
  const ClassroomShareDialog = classroomShare?.component;

  return (
    <section aria-label={t("대화 선택과 내보내기", "Select and export conversation")} className="border-t border-line px-4 py-3 [word-break:keep-all]">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold text-fg-2">{t("선택", "Selected")} {selectedCount}</p>
        <button type="button" className={BUTTON} disabled={disabled || busy || !session?.messages.length} onClick={() => onSelectionChange(session?.messages.map((message) => message.id) ?? [])}>{t("모두 선택", "Select all")}</button>
        <button type="button" className={BUTTON} disabled={disabled || busy || selectedCount === 0} onClick={() => onSelectionChange([])}>{t("선택 해제", "Clear selection")}</button>
        <button type="button" className={BUTTON} disabled={disabled || busy || selectedCount === 0} onClick={download}>{t("대화 파일 저장", "Download conversation")}</button>
        <button type="button" className={BUTTON} disabled={disabled || busy || !ready || selectedCount === 0} onClick={() => void summarize()}>{t("선택한 대화 요약", "Summarize selection")}</button>
        <button type="button" className={BUTTON} disabled={disabled || busy || selectedCount === 0} onClick={() => void share()}>{t("그룹 보드로 공유", "Share to group board")}</button>
        <button type="button" className={BUTTON} disabled={disabled || busy || selectedCount === 0 || ownerId === null} onClick={() => void shareToClassroom()}>{t("교실로 제출", "Submit to classroom")}</button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-fg-2">{t(
        "요약할 때 선택한 내용만 등록한 AI 연결로 보내요. 보드로 보내면 공개 전에 초안을 확인해요.",
        "Summarizing sends only your selection to your configured AI. Board sharing opens a draft for review before publishing.",
      )}</p>
      {busy ? <p role="status" className="mt-2 text-xs text-fg-2">{t("선택한 내용을 준비하고 있어요…", "Preparing your selection…")}</p> : null}
      {feedback ? <p role={feedback.error ? "alert" : "status"} className="mt-2 text-xs text-fg-2">{feedback.text}</p> : null}
      {ClassroomShareDialog && classroomShare?.canAccess() ? (
        <ClassroomShareDialog
          messages={classroomShare.messages}
          title={t("캐릭터 대화 기록", "Character conversation")}
          canAccess={classroomShare.canAccess}
          onClose={() => setClassroomShare(null)}
          onShared={() => {
            if (!classroomShare.canAccess()) return;
            setClassroomShare(null);
            setFeedback({ error: false, text: t("선택한 대화 사본을 교실에 제출했어요.", "Submitted a copy of the selected messages to your classroom.") });
          }}
        />
      ) : null}
      {session?.summary ? (
        <details className="mt-3 rounded-xl border border-line bg-card px-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg">{t("저장한 대화 요약", "Saved conversation summary")}</summary>
          <p className="whitespace-pre-wrap pb-3 text-sm leading-relaxed text-fg">{session.summary.text}</p>
          <button type="button" className={BUTTON} onClick={() => {
            const canAccess = captureAccess();
            if (!canAccess() || !session.summary) return;
            void copyText(session.summary.text).then((ok) => {
              if (canAccess()) setFeedback({ error: !ok, text: ok ? t("요약을 복사했어요.", "Summary copied.") : t("복사하지 못했어요.", "Could not copy the summary.") });
            }, () => {
              if (canAccess()) fail(t("복사하지 못했어요.", "Could not copy the summary."));
            });
          }}>{t("요약 복사", "Copy summary")}</button>
        </details>
      ) : null}
    </section>
  );
}
