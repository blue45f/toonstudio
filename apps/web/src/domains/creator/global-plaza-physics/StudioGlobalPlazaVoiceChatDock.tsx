import {
  Hand,
  Languages,
  Mic,
  MicOff,
  MonitorUp,
  SendHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  PLAZA_LANGUAGE_CODES,
  PLAZA_LANGUAGE_METADATA,
  QUICK_STUDIO_PHRASE_KEYS,
  WEBTOON_STUDIO_GLOSSARY,
  type PlazaChatMessage,
  type PlazaLanguageCode,
  type VoiceSessionState,
} from "./realtime-meeting-voice-chat-engine";
import { ACOUSTIC_ROOMS } from "./vspace-physics-interactions-engine";

/** 자주 쓰는 말 칩: 용어집 항목을 찾아 '내가 쓰는 언어'로 보이고 그 언어로 보낸다. */
const QUICK_PHRASE_ENTRIES = QUICK_STUDIO_PHRASE_KEYS.flatMap((ko) => {
  const entry = WEBTOON_STUDIO_GLOSSARY.find((item) => item.terms.ko === ko);
  return entry ? [entry] : [];
});

export interface StudioGlobalPlazaVoiceChatDockProps {
  readonly voice: VoiceSessionState;
  readonly messages: readonly PlazaChatMessage[];
  readonly viewerLang: PlazaLanguageCode;
  readonly composerLang: PlazaLanguageCode;
  readonly onChangeViewerLang: (lang: PlazaLanguageCode) => void;
  readonly onChangeComposerLang: (lang: PlazaLanguageCode) => void;
  readonly onToggleMute: () => void;
  readonly onToggleHandRaise: () => void;
  readonly onToggleScreenShare: () => void;
  readonly onTypingChange: (isTyping: boolean) => void;
  readonly onSendMessage: (text: string) => void;
}

export function StudioGlobalPlazaVoiceChatDock({
  voice,
  messages,
  viewerLang,
  composerLang,
  onChangeViewerLang,
  onChangeComposerLang,
  onToggleMute,
  onToggleHandRaise,
  onToggleScreenShare,
  onTypingChange,
  onSendMessage,
}: StudioGlobalPlazaVoiceChatDockProps) {
  const bt = useBilingual("StudioGlobalPlazaVoiceChatDock");
  const [draft, setDraft] = useState("");
  const activeRoom = ACOUSTIC_ROOMS.find((room) => room.id === voice.activeRoomId);
  const roomName = activeRoom ? bt(activeRoom.nameKo, activeRoom.nameEn) : voice.activeRoomNameKo;
  const languageLabel = (code: PlazaLanguageCode) =>
    `${bt(PLAZA_LANGUAGE_METADATA[code].labelKo, PLAZA_LANGUAGE_METADATA[code].labelEn)} (${PLAZA_LANGUAGE_METADATA[code].badge})`;
  const isFocusDnd = voice.presenceMode === "focus-dnd";

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSendMessage(cleaned);
    setDraft("");
    onTypingChange(false);
  };

  return (
    <aside className="gpp-card space-y-3" aria-label={bt("회의실 음성과 6개 언어 번역 대화 (예시)", "Room voice and 6-language chat (example)")} data-testid="gpp-voice-chat-dock">
      {/* 회의실 / 근접 음성 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-fg">{bt("회의실 음성 · 6개 언어 번역", "Room voice · 6-language translation")}</h3>
          <p className="text-xs text-fg-2" data-testid="gpp-voice-channel-label">
            {bt("채널", "Channel")}: {roomName} ({voice.activeChannelId}) ·{" "}
            {voice.transportMode === "webrtc-live"
              ? bt("WebRTC 연결", "WebRTC connected")
              : bt("이 기기 안에서만 흉내 내요", "Simulated on this device only")}
          </p>
        </div>
        <span
          className="gpp-pill"
          data-tone={isFocusDnd ? "warn" : undefined}
          data-testid="gpp-voice-connection-badge"
        >
          {isFocusDnd ? <span className="gpp-pill-dot" /> : null}
          {isFocusDnd
            ? bt("방해 금지 (음성 차단)", "Do not disturb (voice muted)")
            : bt("음성 예시 · 마이크 안 씀", "Voice example · mic not used")}
        </span>
      </div>

      {/* 포커스 타임 격리 안내 */}
      {isFocusDnd ? (
        <div className="gpp-focus-banner text-xs" role="status" data-testid="gpp-voice-dnd-notice">
          <p className="font-bold text-fg">{bt("방해 금지 켜짐: 광장 알림과 주변 소리를 막고 있어요", "Do not disturb is on: plaza alerts and nearby voices are blocked")}</p>
          <p className="mt-0.5 text-fg-2">
            {bt(
              "작업하는 동안 다른 목소리와 알림이 들어오지 않아요. 위의 방해 금지를 끄면 회의실 음성으로 돌아가요.",
              "Other voices and alerts stay out while you work. Turn off Do not disturb above to rejoin room voice.",
            )}
          </p>
        </div>
      ) : null}

      {/* 음성 제어 바 */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("음성 회의 조작", "Voice controls")}>
        <button
          type="button"
          className="gpp-btn"
          data-variant={voice.muted ? "danger" : "good"}
          aria-pressed={voice.muted}
          data-testid="gpp-voice-mute-btn"
          onClick={onToggleMute}
        >
          {voice.muted ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
          <span>{bt("음소거", "Mute")}</span>
        </button>

        <button
          type="button"
          className="gpp-btn"
          data-variant={voice.handRaised ? "warn" : undefined}
          aria-pressed={voice.handRaised}
          data-testid="gpp-voice-hand-btn"
          onClick={onToggleHandRaise}
        >
          <Hand className="size-4" aria-hidden="true" />
          <span>{bt("손들기", "Raise hand")}</span>
        </button>

        <button
          type="button"
          className="gpp-btn"
          data-variant={voice.screenSharing ? "primary" : undefined}
          aria-pressed={voice.screenSharing}
          data-testid="gpp-voice-share-btn"
          onClick={onToggleScreenShare}
        >
          <MonitorUp className="size-4" aria-hidden="true" />
          <span>{bt("화면 공유", "Share screen")}</span>
        </button>
      </div>

      {/* 참여자별 방음 격리 / 근접 감쇠 미터 */}
      <div className="space-y-1.5 rounded-xl border border-line bg-canvas p-2.5">
        <div className="flex items-center justify-between text-xs font-semibold text-fg-2">
          <span>{bt("예시 참여자별 들리는 정도", "How loud each example participant sounds")}</span>
        </div>
        <ul className="space-y-1.5">
          {voice.participants.map((peer) => {
            const gainPct = Math.round(peer.effectiveGain * 100);
            return (
              <li
                key={peer.id}
                className="flex items-center justify-between gap-2 text-xs"
                data-testid={`gpp-voice-peer-${peer.id}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {gainPct > 0 ? (
                      <Volume2 className="size-3.5 shrink-0 text-good" aria-hidden="true" />
                    ) : (
                      <VolumeX className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
                    )}
                    <span className="truncate font-semibold text-fg">{bt(peer.name, peer.nameEn)}</span>
                    <span className="text-fg-3">[{PLAZA_LANGUAGE_METADATA[peer.lang].badge}]</span>
                    {peer.handRaised ? <span className="text-warn">✋</span> : null}
                  </div>
                  <p className="truncate text-fg-2">{bt(peer.acousticReasonKo, peer.acousticReasonEn)}</p>
                </div>
                <div className="w-20 shrink-0 text-right">
                  <span className="gpp-num font-bold text-fg">{gainPct}%</span>
                  <div className="gpp-gain-track mt-0.5">
                    <div className="gpp-gain-fill" style={{ width: `${gainPct}%` }} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* 6개국어 번역 표시/작성 언어 선택 */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
          <span className="inline-flex items-center gap-1 text-fg-2">
            <Languages className="size-3.5 text-accent" aria-hidden="true" />
            {bt("번역해서 볼 언어", "Show chat in")}
          </span>
          <select
            aria-label={bt("번역해서 볼 언어", "Show chat in")}
            data-testid="gpp-viewer-lang-select"
            value={viewerLang}
            onChange={(event) => onChangeViewerLang(event.target.value as PlazaLanguageCode)}
            className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
          >
            {PLAZA_LANGUAGE_CODES.map((code) => (
              <option key={code} value={code}>
                {languageLabel(code)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
          <span className="text-fg-2">{bt("내가 쓰는 언어", "I'm writing in")}</span>
          <select
            aria-label={bt("내가 쓰는 언어", "I'm writing in")}
            data-testid="gpp-composer-lang-select"
            value={composerLang}
            onChange={(event) => onChangeComposerLang(event.target.value as PlazaLanguageCode)}
            className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
          >
            {PLAZA_LANGUAGE_CODES.map((code) => (
              <option key={code} value={code}>
                {languageLabel(code)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 실무 핵심 표현 원클릭 입력 칩 */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("웹툰 작업에서 자주 쓰는 말", "Common webtoon work phrases")}>
        {QUICK_PHRASE_ENTRIES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="gpp-chip-btn text-xs"
            onClick={() => onSendMessage(entry.terms[composerLang])}
          >
            {entry.terms[composerLang]}
          </button>
        ))}
      </div>

      {/* 번역 채팅 피드 (원문 + 번역문 동시 표시) */}
      <div
        className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-line bg-canvas p-2.5"
        role="log"
        aria-live="polite"
        aria-label={bt("번역 대화 기록", "Translated chat log")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 번역 채팅 로그 스크롤 영역을 키보드만으로 읽을 수 있도록 영역 자체에 포커스가 필요하다(WCAG 2.1.1).
        tabIndex={0}
        data-testid="gpp-chat-feed"
      >
        {messages.map((msg) => {
          const translated = msg.translations[viewerLang] ?? msg.originalText;
          const isSameLang = msg.senderLang === viewerLang;
          return (
            <article key={msg.id} className="rounded-lg border border-line bg-card p-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-bold text-fg">
                  {bt(msg.senderName, msg.senderNameEn ?? msg.senderName)}{" "}
                  <span className="font-normal text-fg-3">
                    [{PLAZA_LANGUAGE_METADATA[msg.senderLang].badge}]
                  </span>
                </span>
                {msg.matchedGlossaryIds.length > 0 ? (
                  <span className="gpp-pill" data-tone="accent">
                    {bt(`웹툰 용어 ${msg.matchedGlossaryIds.length}개 맞춤`, `${msg.matchedGlossaryIds.length} webtoon terms matched`)}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 font-medium text-fg">{translated}</p>
              {/* 원문은 접어 둔다. 펼친 원문은 보낸 사람의 언어로 표시한다(lang). */}
              {!isSameLang ? (
                <details className="mt-1 border-t border-line text-fg-2" data-testid="gpp-chat-original">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center">
                    {bt("원문 보기", "Show original")} ({PLAZA_LANGUAGE_METADATA[msg.senderLang].badge})
                  </summary>
                  <p lang={msg.senderLang} className="pb-1">
                    {msg.originalText}
                  </p>
                </details>
              ) : null}
            </article>
          );
        })}
      </div>

      {voice.typingUserIds.length > 0 ? (
        <p className="text-xs text-fg-2" data-testid="gpp-typing-indicator">
          {bt("입력 중", "Typing")}: {voice.typingUserIds.join(", ")}
        </p>
      ) : null}

      {/* 메시지 입력 폼 */}
      <form className="flex items-center gap-2" onSubmit={handleSubmit}>
        <input
          type="text"
          value={draft}
          onChange={(event) => {
            const nextVal = event.target.value;
            setDraft(nextVal);
            onTypingChange(nextVal.trim().length > 0);
          }}
          placeholder={bt("예: 선화 20컷 마감, 채색 톤 통일, 단가 협의", "e.g. 20 line-art panels due, match color tone, discuss rate")}
          aria-label={bt("번역 대화 입력", "Translated chat message")}
          data-testid="gpp-chat-input"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 text-xs text-fg"
        />
        <button
          type="submit"
          className="gpp-btn"
          data-variant="primary"
          data-testid="gpp-chat-send-btn"
        >
          <SendHorizontal className="size-4" aria-hidden="true" />
          <span>{bt("보내기", "Send")}</span>
        </button>
      </form>
    </aside>
  );
}
