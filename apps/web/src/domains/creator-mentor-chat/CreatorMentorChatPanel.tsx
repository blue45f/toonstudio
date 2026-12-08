/**
 * 5인 창작 멘토 대화 패널 — 작법·연출·대사·세계관·시대 자문 페르소나로 막힌 장면을 점검한다.
 * BYOK 텍스트 연결이 없으면 가짜 답변 대신 준비된 안내 주제와 /settings/ai 링크를 제공한다.
 */
import { Send, SlidersHorizontal } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { AnswerTuningControls } from "@/domains/creator/public/answer-tuning";
import { useUserAi } from "@/shared/ai/user-ai-store";
import Link from "@/shared/navigation/router-link";

import { createByokMentorEngine, createUnavailableMentorEngine, hasMentorTextRoute } from "./creator-mentor-engine";
import { getMentorPersona, MENTOR_PERSONAS } from "./creator-mentor-personas";
import { DEFAULT_MENTOR_CONTROLS, type MentorAnswerControls, type MentorChatMessage, type MentorPersonaId } from "./creator-mentor-types";

const TAB_ACTIVE = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3.5 text-xs font-semibold text-accent transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const TAB_IDLE = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function CreatorMentorChatPanel() {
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
    <section aria-label="5인 창작 멘토 대화" data-testid="creator-mentor-chat-panel" className="space-y-4 rounded-2xl border border-line bg-card p-4 text-fg sm:p-5">
      <div role="tablist" aria-label="창작 멘토 선택" className="flex gap-1.5 overflow-x-auto overscroll-contain pb-1 sm:flex-wrap">
        {MENTOR_PERSONAS.map((item) => {
          const active = item.id === personaId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => { setPersonaId(item.id); setError(null); }}
              className={active ? TAB_ACTIVE : TAB_IDLE}
            >
              <span>{item.name}</span>
              <span className="text-fg-3">· {item.roleLabel}</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-line bg-panel p-3.5">
        <p className="text-sm font-semibold text-fg [word-break:keep-all]">{persona.name} · {persona.roleLabel}</p>
        <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{persona.description}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-fg-3">
            <SlidersHorizontal size={13} aria-hidden="true" />답변 조절
          </span>
          <AnswerTuningControls value={controls} onChange={setControls} disabled={sending} />
        </div>
      </div>

      {!ready ? (
        <div data-testid="creator-mentor-unconfigured-notice" className="space-y-3 rounded-xl border border-line bg-panel p-4">
          <p className="text-sm font-semibold text-fg [word-break:keep-all]">개인 AI 키를 연결하면 5인 창작 멘토와 바로 대화할 수 있어요.</p>
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            키가 없을 때는 가짜 답변을 만들지 않고, 이 멘토에게 점검받을 수 있는 준비된 주제만 안내해요.
          </p>
          <ul aria-label={`${persona.name} 준비된 안내`} className="flex flex-wrap gap-1.5">
            {persona.starterTopics.map((topic) => (
              <li key={topic} className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2">{topic}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/settings/ai" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-opacity duration-150 hover:opacity-90 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              개인 AI 연결 설정 열기
            </Link>
            <p className="text-xs text-fg-3 [word-break:keep-all]">
              개인 API 키는 내 브라우저 기기에만 저장되며 외부에 공유되지 않아요.
            </p>
          </div>
        </div>
      ) : (
        <>
          <ul role="log" aria-label="멘토 대화 내용" className="flex max-h-72 flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-3.5">
            <li className="rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm leading-relaxed text-fg [word-break:keep-all]">{persona.greeting}</li>
            {messages.map((message, index) => (
              <li key={`${persona.id}-${index}`} className={message.role === "creator" ? "flex justify-end" : "flex justify-start"}>
                <p className={message.role === "creator" ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-accent px-3.5 py-2.5 text-sm leading-relaxed text-on-accent" : "max-w-[85%] whitespace-pre-wrap rounded-2xl border border-line bg-card px-3.5 py-2.5 text-sm leading-relaxed text-fg"}>
                  {message.text}
                </p>
              </li>
            ))}
            {sending ? <li role="status" className="text-xs text-fg-3">{persona.name}가 답변을 정리하는 중…</li> : null}
          </ul>

          <div className="flex flex-wrap gap-1.5" aria-label="추천 질문">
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
            <label className="sr-only" htmlFor="creator-mentor-question-input">멘토에게 물어볼 장면이나 질문</label>
            <input
              id="creator-mentor-question-input"
              value={draft}
              disabled={sending}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={`${persona.name}에게 막힌 장면이나 고민을 물어보세요`}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3.5 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
            />
            <button type="submit" disabled={sending || !draft.trim()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 motion-reduce:transition-none">
              <Send size={14} aria-hidden="true" />보내기
            </button>
          </form>
        </>
      )}
    </section>
  );
}
