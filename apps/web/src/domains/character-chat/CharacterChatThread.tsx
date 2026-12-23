/**
 * 캐릭터 챗 스레드 — 메시지 로그와 입력창.
 *
 * 팬 페이지와 작가 관리 페이지(테스트 대화)가 함께 쓴다. 금지 주제 가드는
 * 엔진 호출 전에 여기서 걸고, 막힌 턴은 스토어에 횟수만 남긴다(내용은 남기지
 * 않는다). 대화 자체는 스토어 세션에 쌓이며 이 브라우저를 벗어나지 않는다.
 *
 * 사용량 쿼터: 입력 영역 위에 쿼터 배지를 상시 노출한다(행동 전 표시).
 * 파일럿은 BYOK 경로라 플랫폼 상한이 없어 "상한 없음" 한 줄로 표시하고,
 * 플랫폼 경로가 열려 상한이 강제되면 잔여 횟수·진행바가 같은 자리에 뜨고
 * 상한 도달 시 전송이 막히며 초기화 시점·대안 행동 안내가 배지로 뜬다.
 *
 * 음성 낭독: 캐릭터 메시지마다 듣기/정지 버튼이 붙고(브라우저 내장 음성만 사용, 지원하지
 * 않으면 버튼 대신 안내), 낭독 도구줄에서 자동 낭독(기본 꺼짐)과 온라인 음성 허용(기본 꺼짐)을
 * 고른다. 소리는 화면을 떠나거나 캐릭터를 바꾸거나 Esc를 누르면 멈춘다.
 */

import { Send, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { USER_AI_SETTINGS_HREF } from "@/shared/ai/user-ai-types";
import { UsageQuotaBadge } from "@/shared/ai/UsageQuotaBadge";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { CharacterChatSpeechToolbar, CharacterMessageSpeakButton } from "./CharacterChatSpeechControls";
import { CharacterConversationParticipants } from "./CharacterConversationParticipants";
import { CharacterConversationTools } from "./CharacterConversationTools";
import { selectCharacterConversationParticipants } from "./character-chat-conversation";
import { normalizeCharacterChatVoicePreference } from "./character-chat-voice";
import { useCharacterConversationGeneration } from "./use-character-conversation-generation";
import { buildCharacterChatQuotaView } from "./character-chat-quota";
import {
  DEFAULT_PERSONA_TONE,
  DEFAULT_SPOILER_FENCE,
  resolvePersonaToneOption,
  resolveSpoilerFenceOption,
  type PersonaToneId,
  type SpoilerFenceId,
} from "./character-chat-scene-starter";
import { useCharacterChatHydrated, useCharacterChatStore } from "./character-chat-store";
import { useCharacterChatSpeech, type CharacterChatSpeech } from "./use-character-chat-speech";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import type { CharacterChatEngine } from "./character-chat-engine";
import type {
  CharacterChatMessage,
  CharacterChatProfile,
} from "./character-chat-types";

export function CharacterAvatar({
  profile,
  size = "md",
}: {
  readonly profile: CharacterChatProfile;
  readonly size?: "sm" | "md";
}) {
  const classes = size === "sm" ? "size-9 text-sm" : "size-12 text-lg";
  if (profile.avatarUrl) {
    return (
      <img src={profile.avatarUrl} alt="" className={cn("shrink-0 rounded-full object-cover", classes)} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full bg-accent-soft font-bold text-accent", classes)}
    >
      {profile.characterName.slice(0, 1)}
    </span>
  );
}

function MessageBubble({
  message,
  profile,
  speech,
  selectable,
  selected,
  listenable,
  onToggle,
  position,
}: {
  /** 대화 도구를 열었을 때만 고르는 칸이 보인다. */
  readonly selectable: boolean;
  readonly selected: boolean;
  readonly onToggle: () => void;
  readonly position: number;
  readonly message: CharacterChatMessage;
  readonly profile: CharacterChatProfile;
  readonly speech: CharacterChatSpeech;
  /** 답변마다 듣기 단추를 붙인다. 키가 없는 첫인사 화면에서는 대화 도구를 열었을 때만 붙인다. */
  readonly listenable: boolean;
}) {
  const t = useBilingual("characterChat");
  const isFan = message.role === "fan";
  const speakerName = message.speakerName || profile.characterName;
  return (
    <li className={cn("flex gap-2.5", isFan ? "flex-row-reverse" : "flex-row")}>
      {selectable ? <label className="flex min-h-11 min-w-11 shrink-0 items-start justify-center pt-3">
        <input type="checkbox" checked={selected} onChange={onToggle} aria-label={t(`대화 메시지 ${position} 선택`, `Select conversation message ${position}`)} />
      </label> : null}
      {!isFan ? <CharacterAvatar profile={profile} size="sm" /> : null}
      <div className={cn("min-w-0 max-w-[75%]", isFan ? "text-right" : "text-left")}>
        {!isFan ? (
          <p className="mb-1 text-xs font-semibold text-fg-3">{speakerName}</p>
        ) : null}
        <p
          className={cn(
            "inline-block break-words whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-left text-sm leading-relaxed",
            isFan
              ? "rounded-br-md bg-accent text-on-accent"
              : "rounded-bl-md bg-raised/70 text-fg",
          )}
        >
          {message.text}
        </p>
        {!isFan && listenable ? (
          <div>
            <CharacterMessageSpeakButton
              speech={{ ...speech, speak: (value) => speech.speak({ ...value, voice: normalizeCharacterChatVoicePreference(profile.voice) }) }}
              messageId={message.id}
              text={message.text}
              characterName={speakerName}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}

export interface ScenePromptDraft {
  readonly id: string;
  readonly text: string;
  readonly autoSend?: boolean;
}

export function CharacterChatThread({
  profile,
  engine,
  ready,
  spoilerFence,
  personaTone,
  scenePromptDraft,
  onConsumeScenePromptDraft,
  opening,
}: {
  readonly profile: CharacterChatProfile;
  readonly engine: CharacterChatEngine;
  readonly ready: boolean;
  readonly spoilerFence?: SpoilerFenceId;
  readonly personaTone?: PersonaToneId;
  readonly scenePromptDraft?: ScenePromptDraft | null;
  readonly onConsumeScenePromptDraft?: () => void;
  /** 아직 아무 말도 안 했을 때 인사 아래에 놓는 말 걸 예시. */
  readonly opening?: ReactNode;
}) {
  const t = useBilingual("characterChat");
  const actorId = useAuthActorId();
  const hydrated = useCharacterChatHydrated();
  const ensureSession = useCharacterChatStore((state) => state.ensureSession);
  const profiles = useCharacterChatStore((state) => state.profiles);
  const setParticipants = useCharacterChatStore((state) => state.setConversationParticipants);
  // 대화 세션은 나눈 본인의 것만 본다 — 다른 계정의 대화가 이어 보이면 안 된다.
  const session = useCharacterChatStore((state) =>
    state.sessions.find(
      (item) => item.profileId === profile.id && (item.ownerId ?? null) === actorId,
    ),
  );

  // 쿼터는 세션 메시지에서 파생한다 — 전송할 때마다 자동으로 최신이 된다.
  const allSessions = useCharacterChatStore((state) => state.sessions);
  const quotaView = buildCharacterChatQuotaView(allSessions, profile.id, {
    // 파일럿은 BYOK 전용이라 플랫폼 상한 미강제. 플랫폼 어댑터가 열리면 true로 바꾼다.
    platformEnforced: false,
  });
  const quotaBlocked = ready && !quotaView.canProceed;

  const [draft, setDraft] = useState("");
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  // 여럿이 대화·듣기·저장은 접어 두고, 읽기에 실패하면 저절로 연다.
  const [toolsOpened, setToolsOpened] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const handledSceneDraftIdRef = useRef<string | null>(null);
  const sceneDraftOriginRef = useRef<{
    readonly id: string;
    readonly ownerId: string | null;
    readonly revision: number;
    readonly profileId: string;
  } | null>(null);
  const speech = useCharacterChatSpeech(profile);
  // 답변은 비동기로 도착하므로, 그때의 최신 낭독 상태를 읽도록 ref에 둔다.
  const toolsOpen = toolsOpened || selectedIds.length > 0 || speech.lastEvent?.type === "failed";
  const speechRef = useRef(speech);
  speechRef.current = speech;

  const participants = useMemo(
    () => selectCharacterConversationParticipants(profile, session, profiles),
    [profile, profiles, session],
  );
  const generation = useCharacterConversationGeneration({
    primary: profile, session, participants, ownerId: actorId, engine, ready: ready && hydrated,
    readAloud: speech.supported && speech.settings.autoRead, spoilerFence, personaTone,
    onAccepted: () => { setDraft(""); },
    onComplete: (reply, speaker) => {
      const latest = speechRef.current;
      if (latest.settings.autoRead && latest.isActiveFor(profile.id)) {
        latest.speak({ id: reply.id, text: reply.text, voice: normalizeCharacterChatVoicePreference(speaker.voice) });
      }
    },
  });
  const { pendingProfileId, sending, notice, error, send: sendConversation, stop: stopGeneration } = generation;
  const pendingProfile = participants.find((item) => item.id === pendingProfileId) ?? profile;

  // 복원이 끝나기 전에 세션을 만들면 복원된 기존 대화에 덮여 사라진다.
  useEffect(() => {
    if (hydrated) ensureSession(profile.id);
  }, [actorId, hydrated, ensureSession, profile.id]);

  useEffect(() => {
    setDraft("");
    setSelectedIds([]);
  }, [actorId, profile.id]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [session?.messages.length, sending]);

  // 읽는 중에 Esc를 누르면 멈춘다. 한글 조합 중의 Esc는 조합 취소이므로 건드리지 않는다.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const stopOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      if (speechRef.current.speakingMessageId !== null) speechRef.current.stop();
    };
    root.addEventListener("keydown", stopOnEscape);
    return () => root.removeEventListener("keydown", stopOnEscape);
  }, []);

  const send = useCallback(async (rawText: string) => {
    await sendConversation(rawText);
  }, [sendConversation]);

  // 장면 스타터 카드에서 전달된 프롬프트 초안/즉시 전송 트리거를 입력창·전송 흐름과 동기화한다.
  useEffect(() => {
    if (!scenePromptDraft) return;
    if (sceneDraftOriginRef.current?.id !== scenePromptDraft.id) {
      sceneDraftOriginRef.current = {
        id: scenePromptDraft.id, ownerId: actorId,
        revision: getAuthSessionRevision(), profileId: profile.id,
      };
    }
    const origin = sceneDraftOriginRef.current;
    // 대기 중 계정이나 캐릭터가 바뀌어도 이전 초안을 새 대화에 보내지 않는다.
    if (!ready || !hydrated || !session || !origin || origin.ownerId !== actorId || origin.profileId !== profile.id
      || origin.revision !== getAuthSessionRevision() || (getAuthUserId() ?? null) !== actorId) return;
    if (handledSceneDraftIdRef.current === scenePromptDraft.id) return;
    const consumeAcceptedDraft = () => {
      handledSceneDraftIdRef.current = scenePromptDraft.id;
      onConsumeScenePromptDraft?.();
    };
    if (scenePromptDraft.autoSend) {
      if (sending) return;
      void sendConversation(scenePromptDraft.text, undefined, consumeAcceptedDraft);
      return;
    }
    setDraft(scenePromptDraft.text);
    inputRef.current?.focus();
    consumeAcceptedDraft();
  }, [actorId, hydrated, onConsumeScenePromptDraft, profile.id, ready, scenePromptDraft, sendConversation, sending, session]);

  const activeFenceOption = spoilerFence
    ? resolveSpoilerFenceOption(spoilerFence)
    : resolveSpoilerFenceOption(DEFAULT_SPOILER_FENCE);
  const activeToneOption = personaTone
    ? resolvePersonaToneOption(personaTone)
    : resolvePersonaToneOption(DEFAULT_PERSONA_TONE);

  const talked = (session?.messages ?? []).some((message) => message.role === "fan");
  const listenable = ready || toolsOpen || talked || speech.speakingMessageId !== null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  };

  return (
    <div ref={rootRef} className="flex min-w-0 flex-1 flex-col">
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label={t("대화 내용", "Conversation")}
        className="flex max-h-[26rem] flex-1 flex-col overflow-y-auto px-4 py-4"
      >
        <ul className="flex flex-col gap-4">
          {(session?.messages ?? []).map((message, index) => (
            <MessageBubble key={message.id} message={message}
              profile={profiles.find((item) => item.id === message.speakerProfileId) ?? profile}
              speech={speech} position={index + 1} selectable={toolsOpen} listenable={listenable} selected={selectedIds.includes(message.id)}
              onToggle={() => setSelectedIds((ids) => ids.includes(message.id)
                ? ids.filter((id) => id !== message.id) : [...ids, message.id])}
            />
          ))}
          {sending ? (
            <li className="flex gap-2.5" aria-label={t("캐릭터가 답을 쓰는 중", "Character is typing")}>
              <CharacterAvatar profile={pendingProfile} size="sm" />
              <p className="rounded-2xl rounded-bl-md border border-line bg-card px-3.5 py-2.5 text-sm text-fg-3">
                {pendingProfile.characterName}
                {t("님이 입력 중…", " is typing…")}
              </p>
            </li>
          ) : null}
        </ul>
        {opening && !sending && !talked ? <div className="mt-5">{opening}</div> : null}
      </div>

      <details id="character-chat-tools" className={cn("border-t border-line text-sm", !ready && TUCKED_FOLD)} open={toolsOpen} onToggle={(event) => setToolsOpened(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center px-4 font-semibold text-fg">{t("대화 도구", "Chat tools")}</summary>
      <div
        role="group"
        aria-label={t("추천 대화 시작 문구", "Suggested conversation starters")}
        className="flex flex-wrap items-center gap-1.5 px-4 pt-3"
      >
        <span className="text-xs font-semibold text-fg-3">
          {t("추천 첫마디", "Icebreakers")}
        </span>
        {[
          t("오늘 기분은 어때?", "How are you feeling today?"),
          t("가장 아끼는 물건이 뭐야?", "What do you treasure most?"),
          t("요즘 제일 신경 쓰이는 일 있어?", "Anything on your mind lately?"),
        ].map((starter) => (
          <button
            key={starter}
            type="button"
            onClick={() => {
              setDraft(starter);
              inputRef.current?.focus();
            }}
            className="min-h-11 min-w-11 rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
          >
            {starter}
          </button>
        ))}
      </div>
      <CharacterConversationParticipants primary={profile} available={profiles} selected={participants} disabled={!hydrated || sending} onChange={(ids) => setParticipants(profile.id, ids)} />
        <div className="px-4 pt-3">
        {spoilerFence || personaTone ? (
          <p
            data-testid="character-chat-active-director"
            className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-fg-2 [word-break:keep-all]"
          >
            <span className="font-bold text-accent">{t("적용 중 연출", "Active direction")}</span>
            <span className="rounded-md bg-panel px-2 py-0.5 font-semibold text-fg">
              {t(activeFenceOption.shortKo, activeFenceOption.shortEn)}
            </span>
            <span aria-hidden="true" className="text-fg-3">·</span>
            <span className="rounded-md bg-panel px-2 py-0.5 font-semibold text-fg">
              {t(activeToneOption.shortKo, activeToneOption.shortEn)}
            </span>
          </p>
        ) : null}
        <CharacterChatSpeechToolbar speech={speech} characterName={profile.characterName} />
        </div>
      <CharacterConversationTools primary={profile} profiles={participants} session={session} selectedIds={selectedIds} onSelectionChange={setSelectedIds} ready={ready} disabled={sending} />
      </details>
      <div className="border-t border-line bg-card px-4 py-3">
        {ready ? (
          <div className="mb-2.5">
            <UsageQuotaBadge view={quotaView} />
            {quotaBlocked ? (
              <Link
                href={USER_AI_SETTINGS_HREF}
                className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
              >
                {t("내 AI 키 등록하러 가기", "Register my AI key")}
              </Link>
            ) : null}
          </div>
        ) : null}
        {notice ? (
          <p role="alert" className="mb-2 flex items-start gap-1.5 text-xs leading-relaxed text-warn">
            <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
            {notice}
          </p>
        ) : null}
        {error ? (
          <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 text-xs text-bad">
            <span className="flex-1 leading-relaxed">{error.text}</span>
            <button
              type="button"
              onClick={() => void sendConversation(error.retry.text, error.retry)}
              disabled={sending}
              className="min-h-11 rounded-lg border border-line px-3 font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
            >
              {t("다시 시도", "Retry")}
            </button>
          </div>
        ) : null}
        {ready ? null : <p className="m-0 text-sm text-fg-2">{t("AI 키를 등록하면 대화할 수 있어요", "Register an AI key to chat")}</p>}
        <form onSubmit={handleSubmit} hidden={!ready} className="flex items-end gap-2 [&[hidden]]:hidden">
          <label className="sr-only" htmlFor={`character-chat-input-${profile.id}`}>
            {t("캐릭터에게 보낼 메시지", "Message to the character")}
          </label>
          <textarea
            id={`character-chat-input-${profile.id}`}
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={2}
            maxLength={1000}
            disabled={!ready || sending || quotaBlocked}
            placeholder={
              quotaBlocked
                ? t("이번 달 대화 상한에 도달했어요", "Monthly message limit reached")
                : ready
                  ? t(`${profile.characterName}에게 말을 걸어 보세요`, `Say something to ${profile.characterName}`)
                  : t("AI 키를 등록하면 대화할 수 있어요", "Register an AI key to chat")
            }
            className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-line bg-panel px-3 py-2.5 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!ready || sending || quotaBlocked || !draft.trim()}
            className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50", ready ? "bg-accent text-on-accent hover:bg-accent/90" : "border border-line text-fg")}
          >
            <Send size={15} aria-hidden />
            {t("보내기", "Send")}
          </button>
          {sending ? <button type="button" onClick={stopGeneration} className="min-h-11 min-w-11 rounded-xl border border-line px-3 text-xs font-semibold text-fg">{t("중단", "Stop")}</button> : null}
        </form>
        <p className="sr-only">
          {t(
            "Enter로 보내고 Shift+Enter로 줄을 바꿔요. 대화는 이 브라우저에만 남아요.",
            "Press Enter to send, Shift+Enter for a new line. This conversation stays in your browser.",
          )}
        </p>
      </div>
    </div>
  );
}
