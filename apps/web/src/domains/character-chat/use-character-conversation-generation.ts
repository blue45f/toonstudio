import { useCallback, useEffect, useRef, useState } from "react";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { guardCharacterChatTurn } from "./character-chat-filter";
import { buildCharacterChatQuotaView } from "./character-chat-quota";
import { useCharacterChatStore } from "./character-chat-store";
import type { CharacterChatEngine, CharacterChatEngineResult } from "./character-chat-engine";
import type { PersonaToneId, SpoilerFenceId } from "./character-chat-scene-starter";
import type { CharacterChatMessage, CharacterChatProfile, CharacterChatSession } from "./character-chat-types";

interface RetryTurn {
  readonly text: string;
  readonly fanMessageId: string;
  readonly remainingIds: readonly string[];
  readonly scope: string;
  readonly revision: number;
}

export function useCharacterConversationGeneration(options: {
  readonly primary: CharacterChatProfile;
  readonly session: CharacterChatSession | undefined;
  readonly participants: readonly CharacterChatProfile[];
  readonly ownerId: string | null;
  readonly engine: CharacterChatEngine;
  readonly ready: boolean;
  readonly readAloud: boolean;
  readonly spoilerFence?: SpoilerFenceId;
  readonly personaTone?: PersonaToneId;
  readonly onAccepted?: () => void;
  readonly onComplete: (reply: CharacterChatMessage, speaker: CharacterChatProfile) => void;
}) {
  const t = useBilingual("characterChat");
  const { primary, session, participants, ownerId, engine, ready, readAloud, spoilerFence, personaTone } = options;
  const [pendingProfileId, setPendingProfileId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<{ readonly text: string; readonly retry: RetryTurn } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const scope = JSON.stringify([ownerId, primary.id, session?.id, spoilerFence, personaTone, participants.map((profile) => [profile.id, profile.updatedAt])]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const onCompleteRef = useRef(options.onComplete);
  onCompleteRef.current = options.onComplete;
  const onAcceptedRef = useRef(options.onAccepted);
  onAcceptedRef.current = options.onAccepted;

  useEffect(() => {
    setPendingProfileId(null);
    setNotice(null);
    setError(null);
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [scope, engine]);

  const stop = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setPendingProfileId(null);
    setNotice(t("답변 생성을 멈췄어요. 받은 답변은 보존돼요.", "Stopped generating. Received replies are kept."));
  }, [t]);

  const send = useCallback(async (
    rawText: string,
    retry?: RetryTurn,
    onAccepted?: () => void,
  ): Promise<boolean> => {
    const text = rawText.trim();
    if (!ready || !session || !text || text.length > 1000 || requestRef.current) return false;
    const revision = getAuthSessionRevision();
    if ((getAuthUserId() ?? null) !== ownerId) return false;
    if (retry && (retry.scope !== scope || retry.revision !== revision)) return false;
    const state = useCharacterChatStore.getState();
    const current = state.getSession(primary.id);
    if (!current || current.id !== session.id) return false;
    const targets = retry
      ? participants.filter((profile) => retry.remainingIds.includes(profile.id))
      : participants;
    if (targets.length === 0) return false;
    for (const profile of targets) {
      const guard = guardCharacterChatTurn(profile, text);
      if (!guard.allowed) {
        state.recordBlockedTurn(profile.id);
        setError(null);
        setNotice(t(
          "작가가 정한 금지 주제(" + guard.matchedTopics.join(", ") + ")는 이야기할 수 없어요. 다른 걸 물어봐 주세요.",
          "The author set this topic (" + guard.matchedTopics.join(", ") + ") as off-limits. Try asking something else.",
        ));
        return false;
      }
      const quota = buildCharacterChatQuotaView(state.sessions, profile.id, { platformEnforced: false });
      if (!quota.canProceed) {
        setNotice(quota.copy.ko.detail || quota.copy.ko.headline);
        return false;
      }
    }
    const writeGuard = { expectedOwnerId: ownerId, expectedSessionId: session.id };
    const fanMessage = retry
      ? current.messages.find((message) => message.id === retry.fanMessageId && message.role === "fan" && message.text === text)
      : state.appendMessage(primary.id, "fan", text, writeGuard);
    if (!fanMessage) return false;
    const controller = new AbortController();
    requestRef.current = controller;
    const canAccess = () => requestRef.current === controller && !controller.signal.aborted
      && getAuthSessionRevision() === revision && (getAuthUserId() ?? null) === ownerId
      && scopeRef.current === scope && useCharacterChatStore.getState().getSession(primary.id)?.id === session.id;
    setNotice(null);
    setError(null);
    // 질문 기록이 끝난 시점에만 초안을 인계한다. 모델의 완료·실패·중단과는 별개다.
    if (!retry) {
      onAcceptedRef.current?.();
      onAccepted?.();
    }
    let lastReply: { readonly message: CharacterChatMessage; readonly profile: CharacterChatProfile } | null = null;
    try {
      for (let index = 0; index < targets.length; index += 1) {
        const profile = targets[index];
        if (!profile || !canAccess()) return false;
        setPendingProfileId(profile.id);
        // 1:1 기록에는 화자 필드가 없다. 원문을 고치지 않고 대표 캐릭터의 발화로 해석한다.
        const history = (useCharacterChatStore.getState().getSession(primary.id)?.messages ?? [])
          .map((message) => message.role === "character" && !message.speakerProfileId && !message.speakerName
            ? { ...message, speakerProfileId: primary.id, speakerName: primary.characterName }
            : message);
        let result: CharacterChatEngineResult;
        try {
          result = await engine.generateReply({
            profile, history, userText: text, userMessageAlreadyIncluded: true,
            signal: controller.signal, readAloud, spoilerFence, personaTone,
          });
        } catch {
          result = { ok: false, code: "request_failed", error: t("답변을 만들지 못했어요.", "Could not generate a reply.") };
        }
        if (!canAccess()) return false;
        if (!result.ok) {
          setError({
            text: profile.characterName + ": " + result.error,
            retry: { text, fanMessageId: fanMessage.id, remainingIds: targets.slice(index).map((item) => item.id), scope, revision },
          });
          return true;
        }
        const reply = useCharacterChatStore.getState().appendMessage(
          primary.id, "character", result.text, { ...writeGuard, speakerProfileId: profile.id },
        );
        if (!reply) return false;
        lastReply = { message: reply, profile };
      }
      if (canAccess() && lastReply) onCompleteRef.current(lastReply.message, lastReply.profile);
      return true;
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setPendingProfileId(null);
      }
    }
  }, [engine, ownerId, participants, personaTone, primary.characterName, primary.id, readAloud, ready, scope, session, spoilerFence, t]);

  return { pendingProfileId, sending: pendingProfileId !== null, notice, error, send, stop };
}
