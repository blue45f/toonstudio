/**
 * 5인 창작 멘토 대화 패널 — 작법·연출·대사·세계관·시대 자문 페르소나로 막힌 장면을 점검한다.
 * BYOK 텍스트 연결이 없으면 가짜 답변 대신 준비된 안내 주제와 /settings/ai 링크를 제공한다.
 */
import { ChevronDown, Send, SlidersHorizontal } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { AnswerTuningControls } from "@/domains/creator/public/answer-tuning";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { createByokMentorEngine, createUnavailableMentorEngine, hasMentorTextRoute } from "./creator-mentor-engine";
import { getMentorPersona, MENTOR_PERSONAS } from "./creator-mentor-personas";
import { DEFAULT_MENTOR_CONTROLS, type MentorAnswerControls, type MentorChatMessage, type MentorPersonaId } from "./creator-mentor-types";

const TAB_ACTIVE = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3.5 text-xs font-semibold text-accent transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const TAB_IDLE = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function CreatorMentorChatPanel() {
  const bt = useBilingual("CreatorMentorChatPanel");
  const locale = getCurrentUiLocale();
  const { configuration } = useUserAi();
  const ready = useMemo(() => hasMentorTextRoute(configuration), [configuration]);
  const engine = useMemo(() => (ready ? createByokMentorEngine() : createUnavailableMentorEngine()), [ready]);

  const [personaId, setPersonaId] = useState<MentorPersonaId>(MENTOR_PERSONAS[0]!.id);
  const [controls, setControls] = useState<MentorAnswerControls>(DEFAULT_MENTOR_CONTROLS);
  const [messagesByPersona, setMessagesByPersona] = useState<Readonly<Record<string, readonly MentorChatMessage[]>>>({});
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const persona = getMentorPersona(personaId);
  const messages = messagesByPersona[personaId] ?? [];
  const totalTurns = Object.values(messagesByPersona).reduce((sum, list) => sum + list.length, 0);

  const sendQuestion = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending || !ready) return;
    const history = messages;
    const nextHistory: MentorChatMessage[] = [...history, { role: "creator", text }];
    setMessagesByPersona((prev) => ({ ...prev, [personaId]: nextHistory }));
    setDraft("");
    setError(null);
    setSending(true);
    const result = await engine.generateReply({ persona, controls, history, userText: text });
    setSending(false);
    if (result.ok) {
      setMessagesByPersona((prev) => ({ ...prev, [personaId]: [...nextHistory, { role: "mentor", text: result.text }] }));
    } else {
      setError(result.error);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(draft);
  };

  return (
    <section aria-label={bt("5인 창작 멘토 대화", "5-Mentor creative consultation")} data-testid="creator-mentor-chat-panel" className="space-y-4 rounded-2xl border border-line bg-card p-4 text-fg sm:p-5">
      <SurfaceTelemetryAudioHud
        testId="creator-mentor-telemetry-hud"
        audioButtonTestId="creator-mentor-telemetry-audio-btn"
        locale={locale === "en" ? "en" : "ko"}
        title={bt("창작 멘토 자문 준비도", "Creative mentor readiness")}
        summaryBadge={ready ? bt("BYOK 연결됨", "BYOK active") : bt("안내 모드", "Guide mode")}
        segments={[
          { id: "mentors", label: bt("전문 멘토", "Mentors"), value: MENTOR_PERSONAS.length, tone: "accent" },
          { id: "topics", label: bt("준비 주제", "Starter topics"), value: persona.starterTopics.length, tone: "cool" },
          { id: "turns", label: bt("대화 턴", "Turns"), value: totalTurns, tone: ready ? "good" : "muted" },
        ]}
      />

      <div role="tablist" aria-label={bt("창작 멘토 선택", "Select creative mentor")} className="flex gap-1.5 overflow-x-auto overscroll-contain pb-1 sm:flex-wrap">
        {MENTOR_PERSONAS.map((item) => {
          const active = item.id === personaId;
          return (
            <button
              key={item.id}
              id={`mentor-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`mentor-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => { setPersonaId(item.id); setError(null); }}
              className={active ? TAB_ACTIVE : TAB_IDLE}
            >
              <span>{item.name}</span>
              <span className="text-fg-3">· {item.roleLabel}</span>
            </button>
          );
        })}
      </div>

      <div id={`mentor-panel-${persona.id}`} role="tabpanel" aria-labelledby={`mentor-tab-${persona.id}`} className="rounded-xl border border-line bg-panel p-3.5">
        <p className="text-sm font-semibold text-fg [word-break:keep-all]">{persona.name} · {persona.roleLabel}</p>
        <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{persona.description}</p>
        <details open className="group mt-3 border-t border-line pt-2.5">
          <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-fg-3 hover:text-fg [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1">
              <SlidersHorizontal size={13} aria-hidden="true" />
              {bt("답변 조절", "Response tuning")}
            </span>
            <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <AnswerTuningControls value={controls} onChange={setControls} disabled={sending} />
          </div>
        </details>
      </div>

      {!ready ? (
        <div data-testid="creator-mentor-unconfigured-notice" className="space-y-3 rounded-xl border border-line bg-panel p-4">
          <p className="text-sm font-semibold text-fg [word-break:keep-all]">
            {bt("개인 AI 키를 연결하면 5인 창작 멘토와 바로 대화할 수 있어요.", "Connect your personal AI key to chat with all 5 creative mentors.")}
          </p>
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt("키 미연결 상태에서는 가짜 답변 대신 점검 가능한 주제만 안내해요.", "Without a key, we list verified review topics instead of generating fake replies.")}
          </p>
          <ul aria-label={bt(`${persona.name} 준비된 안내`, `${persona.name} starter topics`)} className="flex flex-wrap gap-1.5">
            {persona.starterTopics.map((topic) => (
              <li key={topic} className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2">{topic}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/settings/ai" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-opacity duration-150 hover:opacity-90 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {bt("개인 AI 연결 설정 열기", "Open personal AI settings")}
            </Link>
            <p className="text-xs text-fg-3 [word-break:keep-all]">
              {bt("API 키는 이 브라우저 기기에만 저장돼요.", "Your API key stays stored only on this browser device.")}
            </p>
          </div>
        </div>
      ) : (
        <>
          <ul role="log" aria-label={bt("멘토 대화 내용", "Mentor conversation")} className="flex max-h-72 flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-3.5">
            <li className="rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm leading-relaxed text-fg [word-break:keep-all]">{persona.greeting}</li>
            {messages.map((message, index) => (
              <li key={`${persona.id}-${index}`} className={message.role === "creator" ? "flex justify-end" : "flex justify-start"}>
                <p className={message.role === "creator" ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-accent px-3.5 py-2.5 text-sm leading-relaxed text-on-accent" : "max-w-[85%] whitespace-pre-wrap rounded-2xl border border-line bg-card px-3.5 py-2.5 text-sm leading-relaxed text-fg"}>
                  {message.text}
                </p>
              </li>
            ))}
            {sending ? <li role="status" className="text-xs text-fg-3">{bt(`${persona.name}가 답변을 정리하는 중…`, `${persona.name} is drafting a reply…`)}</li> : null}
          </ul>

          <div className="flex flex-wrap gap-1.5" aria-label={bt("추천 질문", "Suggested questions")}>
            {persona.questionChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sending}
                onClick={() => void sendQuestion(chip)}
                className="min-h-11 rounded-xl border border-line bg-panel px-3 text-left text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-accent/50 hover:text-fg disabled:opacity-50 motion-reduce:transition-none [word-break:keep-all]"
              >
                {chip}
              </button>
            ))}
          </div>

          {error ? <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3.5 py-2.5 text-xs text-bad">{error}</p> : null}

          <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="creator-mentor-question-input">{bt("멘토에게 물어볼 장면이나 질문", "Scene or question for mentor")}</label>
            <input
              id="creator-mentor-question-input"
              value={draft}
              disabled={sending}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={bt(`${persona.name}에게 막힌 장면이나 고민을 물어보세요`, `Ask ${persona.name} about a stuck scene`)}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3.5 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
            />
            <button type="submit" disabled={sending || !draft.trim()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 motion-reduce:transition-none">
              <Send size={14} aria-hidden="true" />{bt("보내기", "Send")}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
