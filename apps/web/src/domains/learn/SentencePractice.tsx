import { useId, useMemo, useState } from "react";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { PRACTICE_SAMPLE, preparePractice, scoreTyping } from "./sentence-practice";

import "./sentence-practice.css";

type Drill = "type" | "quiz";
type Mode = "write" | "read" | Drill;
interface Attempt {
  readonly value: string;
  readonly score?: ReturnType<typeof scoreTyping>;
  readonly missed: boolean;
}
type Work = Record<Drill, Record<number, Attempt>>;

export function SentencePractice() {
  const actor = useAuthActorId();
  return <PracticeSheet key={JSON.stringify(actor)} />;
}

function PracticeSheet() {
  const bi = useBilingual("sentencePractice");
  const hintId = useId();
  const promptId = useId();
  const [mode, setMode] = useState<Mode>("write");
  const [draft, setDraft] = useState("");
  const [position, setPosition] = useState(0);
  const [large, setLarge] = useState(false);
  const [read, setRead] = useState<ReadonlySet<number>>(new Set());
  const [work, setWork] = useState<Work>({ type: {}, quiz: {} });
  const [composing, setComposing] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const { items, error } = useMemo(() => preparePractice(draft), [draft]);
  const current = items[position];
  const modes = {
    write: bi("글쓰기", "Write"),
    read: bi("읽기", "Read"),
    type: bi("타자", "Type"),
    quiz: bi("빈칸 퀴즈", "Fill in the blank"),
  };
  const activity = mode === "type" || mode === "quiz" ? mode : null;
  const responses: Record<number, Attempt> = activity ? work[activity] : {};
  const attempt = responses[position];
  const score = attempt?.score;
  const completed = activity ? Object.values(responses).filter((answer) => answer.score?.correct).length : read.size;
  const review = items.findIndex((_, index) => responses[index]?.missed && (position !== index || !!responses[index].score));
  const oversized = (attempt?.value.length ?? 0) > 12_000;
  const warnings = {
    empty: bi("글자나 숫자를 넣어 주세요.", "Use letters or numbers to start."),
    length: bi("연습할 부분을 2,000자 이내로 줄여 주세요.", "Choose up to 2,000 characters for practice."),
    sentence: bi("180자를 넘는 문장은 줄을 나눠 주세요.", "Add a line break to sentences longer than 180 characters."),
  };

  function revise(text: string) {
    setDraft(text);
    setDownloadFailed(false);
    setPosition(0);
    setRead(new Set());
    setWork({ type: {}, quiz: {} });
  }

  function updateAnswer(kind: Drill, answer: Attempt) {
    setWork((previous) => ({ ...previous, [kind]: { ...previous[kind], [position]: answer } }));
  }

  function grade() {
    if (!activity || !current || composing || oversized || !attempt?.value.trim()) return;
    const result = activity === "type"
      ? scoreTyping(current.text, attempt.value)
      : scoreTyping(current.answer, attempt.value.trim());
    updateAnswer(activity, { value: attempt.value, score: result, missed: !result.correct });
  }

  function retry(kind: Drill, index: number) {
    setWork((previous) => ({ ...previous, [kind]: { ...previous[kind], [index]: { value: "", missed: true } } }));
    setComposing(false);
    setPosition(index);
  }

  return (
    <section className="sentence-practice" aria-label={bi("문장 연습", "Sentence practice")}>
      <div className="sentence-practice-row" role="group" aria-label={bi("연습 방식", "Practice mode")}>
        {(["write", "read", "type", "quiz"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={kind !== "write" && !current}
            aria-pressed={mode === kind}
            onClick={() => { setComposing(false); setMode(kind); }}
          >{modes[kind]}</button>
        ))}
      </div>

      {mode === "write" && <>
        <label>
          <strong>{bi("연습할 글", "Practice text")}</strong>
          <textarea
            rows={5}
            aria-describedby={hintId}
            value={draft}
            onChange={(event) => revise(event.currentTarget.value)}
            placeholder={bi("비가 그친 뒤, 주인공은 무엇을 발견했나요?", "What did the main character find after the rain?")}
          />
        </label>
        <p id={hintId}>{bi("글을 고치면 연습 기록이 초기화돼요. 이 화면을 떠나거나 계정을 바꾸기 전에 글을 저장하세요.",
          "Editing clears your practice results. Save your text before leaving this page or switching accounts.")}</p>
        <div className="sentence-practice-row">
          {!draft && <button type="button" onClick={() => revise(PRACTICE_SAMPLE)}>{bi("예시 불러오기", "Load sample")}</button>}
          {draft && <button type="button" onClick={() => setDownloadFailed(!downloadTextFile("practice.txt", draft, "text/plain;charset=utf-8"))}>
            {bi("글 TXT 저장", "Save as TXT")}
          </button>}
          <span role="status">{draft && (error ? warnings[error] : <>{bi("연습할 문장", "Sentences")} {items.length}</>)}</span>
        </div>
        {downloadFailed && <p role="alert">{bi("파일 저장을 시작하지 못했어요. 글을 직접 복사해 주세요.", "Download failed. Copy your text manually.")}</p>}
      </>}

      {mode !== "write" && current && <>
        <div className="sentence-practice-row" aria-live="polite">
          <strong>{bi("문장", "Sentence")} {position + 1} / {items.length}</strong>
          <span>{mode === "read" ? bi("읽음", "Read") : bi("정답", "Correct")} {completed} / {items.length}</span>
          {completed === items.length && <strong>{bi("모두 완료했어요!", "All done!")}</strong>}
        </div>
        <progress aria-label={modes[mode]} value={completed} max={items.length} />
        <p id={promptId} className="sentence-practice-prompt" data-large={mode === "read" && large} aria-live="polite">
          {mode === "quiz" ? current.prompt : current.text}
        </p>
        {mode === "read" && (
          <div className="sentence-practice-row">
            <button type="button" aria-pressed={large} onClick={() => setLarge(!large)}>
              {bi("크게 보기", "Large print")}
            </button>
            <button type="button" aria-pressed={read.has(position)} onClick={() => {
              const next = new Set(read);
              if (next.has(position)) next.delete(position);
              else next.add(position);
              setRead(next);
            }}>{bi("읽음 표시", "Mark as read")}</button>
          </div>
        )}
        {activity && <>
          <label>
            <strong>{activity === "type" ? bi("따라 쓸 문장", "Type the sentence") : bi("빈칸에 들어갈 말", "Missing word")}</strong>
            <input
              type="text"
              value={attempt?.value ?? ""}
              aria-describedby={promptId}
              autoComplete="off"
              spellCheck={false}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                event.preventDefault();
                grade();
              }}
              onChange={(event) => updateAnswer(activity, { value: event.currentTarget.value, missed: attempt?.missed ?? false })}
            />
          </label>
          <div className="sentence-practice-row">
            <button type="button" disabled={composing || oversized || !attempt?.value.trim()} onClick={grade}>{bi("채점", "Check")}</button>
            <span role="status">
              {oversized && bi("답이 너무 길어요. 한 문장만 입력해 주세요.", "Answer too long. Enter a single sentence.")}
              {score && <>
                {activity === "type" && <>{bi("정확도", "Accuracy")} {score.percent}% · </>}
                {score.correct ? bi("정답이에요!", "Correct!") : activity === "type"
                  ? <>{bi("처음 다른 글자 위치", "First difference at character")} {score.firstMismatch}</>
                  : <>{bi("다시 써 보세요. 정답은", "Try again. Answer")} <strong>{current.answer}</strong></>}
              </>}
            </span>
          </div>
        </>}
        <div className="sentence-practice-row">
          <button type="button" disabled={!position} onClick={() => { setComposing(false); setPosition(position - 1); }}>
            {bi("이전 문장", "Previous sentence")}
          </button>
          <button type="button" disabled={position + 1 >= items.length} onClick={() => { setComposing(false); setPosition(position + 1); }}>
            {bi("다음 문장", "Next sentence")}
          </button>
          {activity && review >= 0 && <button type="button" onClick={() => retry(activity, review)}>
            {bi("오답 다시 풀기", "Retry missed answer")}
          </button>}
        </div>
      </>}
    </section>
  );

}
