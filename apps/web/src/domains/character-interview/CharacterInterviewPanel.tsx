/**
 * 캐릭터 인터뷰 패널 — 작가가 자기 캐릭터와 대화하며 설정·말투를 검증하는 표면.
 */

import { BookOpen, Save, Send } from "lucide-react";
import { useMemo, useState } from "react";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { restStatusText } from "../../shared/rest-status-i18n";
import type { StudioStoryBible } from "../creator/public/story-bible";
import type { StudioStoryBibleNarrative } from "../creator/public/story-character-profile";

import {
  buildCharacterInterviewCanon,
  buildInterviewMemo,
  buildInterviewQuestionChips,
  findInterviewExchange,
  interviewMemoSheetPatch,
  INTERVIEW_GROUNDING_FIELD_LABELS,
  INTERVIEW_MEMO_KIND_LABELS,
  INTERVIEW_MEMO_KINDS,
  type CharacterInterviewMemo,
  type CharacterInterviewMessage,
  type InterviewMemoKind,
} from "./character-interview";
import type { CharacterInterviewEngine } from "./character-interview-engine";

export interface CharacterInterviewPanelProps {
  readonly bible: StudioStoryBible;
  readonly narrative: StudioStoryBibleNarrative;
  /** character-chat 엔진을 감싼 인터뷰 엔진(호스트가 resolveCharacterChatEngine 결과를 주입). */
  readonly engine: CharacterInterviewEngine;
  /** AI 키가 등록돼 대화할 수 있는 상태인지. */
  readonly ready: boolean;
  readonly workTitle?: string;
  readonly authorName?: string;
  readonly initialCharacterId?: string;
  /** 저장된 메모(controlled). 없으면 패널 내부에 쌓는다. */
  readonly memos?: readonly CharacterInterviewMemo[];
  readonly onSaveMemo?: (memo: CharacterInterviewMemo) => void;
  /** 캐논 시트 쓰기/편집 화면으로 보내는 동선. */
  readonly onOpenCanonSheet?: (characterId: string) => void;
  /** AI 키 등록 화면(/settings/ai)으로 보내는 동선. */
  readonly onOpenAiSettings?: () => void;
}

let messageSeq = 0;
function nextMessageId(): string {
  messageSeq += 1;
  return `interview-msg-${messageSeq}`;
}

function MemoSaveRow(props: {
  readonly disabled: boolean;
  readonly onSave: (kind: InterviewMemoKind) => void;
}) {
  const bt = useBilingual("CharacterInterviewPanel");
  const [kind, setKind] = useState<InterviewMemoKind>("free");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <select
        aria-label={bt("메모 종류", "Memo kind")}
        value={kind}
        disabled={props.disabled}
        onChange={(event) => setKind(event.target.value as InterviewMemoKind)}
        className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2"
      >
        {INTERVIEW_MEMO_KINDS.map((entry) => (
          <option key={entry} value={entry}>
            {INTERVIEW_MEMO_KIND_LABELS[entry]}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={props.disabled}
        onClick={() => props.onSave(kind)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent disabled:opacity-50"
      >
        <Save size={13} aria-hidden />
        {bt("설정 메모로 저장", "Save as canon memo")}
      </button>
    </div>
  );
}

export function CharacterInterviewPanel(props: CharacterInterviewPanelProps) {
  const bt = useBilingual("CharacterInterviewPanel");
  const locale = getCurrentUiLocale();
  const characters = props.bible.characters;
  const [characterId, setCharacterId] = useState<string>(
    props.initialCharacterId ?? characters[0]?.id ?? "",
  );
  const canon = useMemo(
    () =>
      characterId
        ? buildCharacterInterviewCanon(props.bible, props.narrative, characterId, {
            workTitle: props.workTitle,
            authorName: props.authorName,
          })
        : null,
    [props.bible, props.narrative, characterId, props.workTitle, props.authorName],
  );
  const chips = useMemo(() => (canon ? buildInterviewQuestionChips(canon) : []), [canon]);

  const [messagesByCharacter, setMessagesByCharacter] = useState<
    Readonly<Record<string, readonly CharacterInterviewMessage[]>>
  >({});
  const [internalMemos, setInternalMemos] = useState<readonly CharacterInterviewMemo[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const messages = (characterId ? messagesByCharacter[characterId] : undefined) ?? [];
  const memos = props.memos ?? internalMemos;
  const characterMemos = memos.filter((memo) => memo.characterId === characterId);
  const sheetProfile =
    props.narrative.profiles.find((profile) => profile.characterId === characterId) ?? null;
  const canChat = Boolean(canon?.grounding.grounded) && props.ready;
  const sourcedCount = canon?.grounding.sourcedFields.length ?? 0;
  const missingCount = canon?.grounding.missingFields.length ?? 0;

  const send = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending || !canon || !canChat) return;
    const history = messages;
    const authorMessage: CharacterInterviewMessage = {
      id: nextMessageId(),
      role: "author",
      text,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...history, authorMessage];
    setMessagesByCharacter((prev) => ({ ...prev, [characterId]: nextHistory }));
    setDraft("");
    setError(null);
    setSavedNotice(null);
    setSending(true);
    const result = await props.engine.generateReply({
      profile: canon.profile,
      history,
      userText: text,
    });
    setSending(false);
    if (result.ok) {
      setNotConfigured(false);
      const characterMessage: CharacterInterviewMessage = {
        id: nextMessageId(),
        role: "character",
        text: result.text,
        createdAt: new Date().toISOString(),
      };
      setMessagesByCharacter((prev) => ({
        ...prev,
        [characterId]: [...nextHistory, characterMessage],
      }));
    } else {
      if (result.code === "not_configured") setNotConfigured(true);
      setError(result.error);
    }
  };

  const saveMemo = (answer: CharacterInterviewMessage, kind: InterviewMemoKind) => {
    if (!canon) return;
    const exchange = findInterviewExchange(messages, answer.id);
    const memo = buildInterviewMemo({
      characterId,
      characterName: canon.grounding.characterName,
      kind,
      answer,
      question: exchange?.question ?? null,
    });
    if (!memo) return;
    if (props.onSaveMemo) props.onSaveMemo(memo);
    else setInternalMemos((prev) => [memo, ...prev]);
    setSavedNotice(bt(`"${memo.title}"를 저장했어요.`, `Saved "${memo.title}".`));
  };

  if (characters.length === 0) {
    return (
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-base font-bold text-fg">{bt("캐릭터 인터뷰", "Character interview")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-2">
          {restStatusText("rest.status.characterInterview.empty", "아직 캐릭터가 없어요. 스토리 바이블에 캐릭터를 먼저 만들면 그 캐릭터와 인터뷰할 수 있어요.")}
        </p>
      </section>
    );
  }

  return (
    <section className="flex flex-col rounded-2xl border border-line bg-card">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <h2 className="text-base font-bold text-fg">{bt("캐릭터 인터뷰", "Character interview")}</h2>
        <label className="sr-only" htmlFor="character-interview-character">
          {bt("인터뷰할 캐릭터", "Character to interview")}
        </label>
        <select
          id="character-interview-character"
          value={characterId}
          onChange={(event) => {
            setCharacterId(event.target.value);
            setDraft("");
            setError(null);
            setSavedNotice(null);
          }}
          className="min-h-11 rounded-xl border border-line bg-panel px-3 text-sm font-bold text-fg"
        >
          {characters.map((character) => (
            <option key={character.id} value={character.id}>
              {character.name}
            </option>
          ))}
        </select>
        {props.onOpenCanonSheet && characterId ? (
          <button
            type="button"
            onClick={() => props.onOpenCanonSheet?.(characterId)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
          >
            <BookOpen size={15} aria-hidden />
            {bt("캐논 시트 열기", "Open canon sheet")}
          </button>
        ) : null}
      </header>

      <div className="border-b border-line bg-panel/60 px-4 py-3">
        <SurfaceTelemetryAudioHud
          testId="character-interview-telemetry-hud"
          audioButtonTestId="character-interview-telemetry-audio-btn"
          locale={locale === "en" ? "en" : "ko"}
          title={bt("캐논 설정 근거 분포", "Canon grounding distribution")}
          summaryBadge={canChat ? bt("대화 준비됨", "Ready") : bt("시트·키 점검", "Needs setup")}
          segments={[
            { id: "sourced", label: bt("등록 필드", "Sourced"), value: sourcedCount, tone: "good" },
            { id: "missing", label: bt("누락 필드", "Missing"), value: missingCount, tone: missingCount > 0 ? "warn" : "cool" },
            { id: "turns", label: bt("대화·메모", "Turns & memos"), value: messages.length + characterMemos.length, tone: "accent" },
          ]}
        />
      </div>

      {canon ? (
        <div role="region" className="border-b border-line bg-panel px-4 py-3" aria-label={bt("공식 캐릭터 설정표 완성도", "Canon character sheet completeness")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-fg-3 [word-break:keep-all]">
              {bt("공식 캐릭터 설정표 근거 — 등록된 설정만 답변에 반영해요.", "Canon grounding — replies use only registered character sheet fields.")}
            </p>
            {(() => {
              const total = Math.max(1, sourcedCount + missingCount);
              const pct = Math.round((sourcedCount / total) * 100);
              return (
                <span className="text-xs font-semibold tabular-nums text-accent">
                  {bt(`완성도 ${pct}% (${sourcedCount}/${total})`, `Completeness ${pct}% (${sourcedCount}/${total})`)}
                </span>
              );
            })()}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {canon.grounding.sourcedFields.map((field) => (
              <span
                key={field}
                className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent"
              >
                {INTERVIEW_GROUNDING_FIELD_LABELS[field]} {bt("등록됨", "set")}
              </span>
            ))}
            {canon.grounding.missingFields.map((field) => (
              <span
                key={field}
                className="rounded-full border border-line px-2.5 py-1 text-xs font-semibold text-fg-3"
              >
                {INTERVIEW_GROUNDING_FIELD_LABELS[field]} {bt("비어 있음", "empty")}
              </span>
            ))}
          </div>
          {!canon.grounding.grounded ? (
            <p role="alert" className="mt-2 text-xs leading-relaxed text-warn [word-break:keep-all]">
              {restStatusText("rest.status.characterInterview.groundingMissing", "성격과 말투가 시트에 있어야 인터뷰를 시작할 수 있어요. 비어 있는 항목을 먼저 채워 주세요. 근거 없는 답으로는 설정을 검증할 수 없어요.")}
            </p>
          ) : null}
        </div>
      ) : null}

      <ul role="log" aria-label={bt("인터뷰 내용", "Interview log")} className="flex max-h-[26rem] flex-col gap-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <li className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {canon?.grounding.grounded
              ? bt(`${canon.grounding.characterName}에게 성격·말투를 물어보세요. 아래 질문 칩으로 바로 시작할 수 있어요.`, `Ask ${canon.grounding.characterName} to verify voice and traits using the question chips below.`)
              : bt("공식 캐릭터 설정표를 채우면 인터뷰를 시작할 수 있어요.", "Complete the canon sheet to begin interviewing.")}
          </li>
        ) : null}
        {messages.map((message) => (
          <li
            key={message.id}
            className={message.role === "author" ? "flex flex-col items-end" : "flex flex-col items-start"}
          >
            <p
              className={
                message.role === "author"
                  ? "inline-block max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 text-left text-sm leading-relaxed text-on-accent"
                  : "inline-block max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-line bg-panel px-3.5 py-2.5 text-left text-sm leading-relaxed text-fg"
              }
            >
              {message.text}
            </p>
            {message.role === "character" ? (
              <MemoSaveRow disabled={sending} onSave={(kind) => saveMemo(message, kind)} />
            ) : null}
          </li>
        ))}
        {sending ? (
          <li className="text-sm text-fg-3">{bt(`${canon?.grounding.characterName ?? ""}님이 답을 쓰는 중…`, `${canon?.grounding.characterName ?? "Character"} is replying…`)}</li>
        ) : null}
      </ul>

      <div className="border-t border-line px-4 py-3">
        {chips.length > 0 && canon?.grounding.grounded ? (
          <div role="group" className="mb-3 flex flex-wrap gap-1.5" aria-label={bt("검증 질문", "Verification questions")}>
            {chips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={!canChat || sending}
                onClick={() => void send(chip)}
                className="min-h-11 rounded-full border border-line px-3 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-accent disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>
        ) : null}
        {notConfigured ? (
          <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 text-xs leading-relaxed text-warn">
            <span className="flex-1">
              {bt("AI 키를 등록하면 인터뷰를 시작할 수 있어요.", "Register your AI key to start interviewing.")}
            </span>
            {props.onOpenAiSettings ? (
              <button
                type="button"
                onClick={props.onOpenAiSettings}
                className="min-h-11 rounded-lg border border-line px-3 font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
              >
                {bt("AI 키 등록하기", "Register AI key")}
              </button>
            ) : null}
          </div>
        ) : null}
        {error && !notConfigured ? (
          <p role="alert" className="mb-2 text-xs leading-relaxed text-bad">
            {error}
          </p>
        ) : null}
        {savedNotice ? (
          <p className="mb-2 text-xs font-semibold text-accent">{savedNotice}</p>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
          className="flex items-end gap-2"
        >
          <label className="sr-only" htmlFor="character-interview-input">
            {bt("캐릭터에게 물어볼 질문", "Question for character")}
          </label>
          <textarea
            id="character-interview-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send(draft);
              }
            }}
            rows={2}
            maxLength={1000}
            disabled={!canChat || sending}
            placeholder={
              !canon?.grounding.grounded
                ? bt("캐논 시트의 성격·말투를 먼저 채워 주세요", "Fill traits and voice in the canon sheet first")
                : !props.ready
                  ? bt("AI 키를 등록하면 인터뷰할 수 있어요", "Register an AI key to interview")
                  : bt(`${canon.grounding.characterName}에게 물어보세요`, `Ask ${canon.grounding.characterName}`)
            }
            className="min-h-11 flex-1 resize-none rounded-xl border border-line bg-panel px-3 py-2.5 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canChat || sending || !draft.trim()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={15} aria-hidden />
            {bt("묻기", "Ask")}
          </button>
        </form>
      </div>

      {characterMemos.length > 0 ? (
        <div role="region" className="border-t border-line px-4 py-3" aria-label={bt("저장한 설정 메모", "Saved canon memos")}>
          <h3 className="text-sm font-bold text-fg">{bt(`설정 메모 (${characterMemos.length})`, `Canon memos (${characterMemos.length})`)}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {characterMemos.map((memo) => {
              const patch = interviewMemoSheetPatch(memo, sheetProfile);
              return (
                <li key={memo.id} className="rounded-xl border border-line bg-panel px-3 py-2.5">
                  <p className="text-xs font-bold text-fg-2">{memo.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-fg">{memo.body}</p>
                  {patch ? (
                    <p className="mt-1 text-xs leading-relaxed text-fg-3">
                      {patch.alreadyReflected
                        ? bt(`이미 시트 ${patch.fieldLabel}에 반영돼 있어요.`, `Already reflected in ${patch.fieldLabel}.`)
                        : bt(`시트 ${patch.fieldLabel}에 덧붙일 수 있어요.`, `Ready to append to ${patch.fieldLabel}.`)}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs leading-relaxed text-fg-3">
                      {bt("자유 메모는 작가 메모로만 남아요.", "Free memos stay as author notes.")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
