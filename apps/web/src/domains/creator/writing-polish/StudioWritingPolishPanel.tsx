/**
 * 이야기 글에서 고쳐 볼 문장을 찾아 고치기 전과 후를 나란히 보여 주는 목록.
 *
 * 적용을 눌러야만 본문이 바뀐다. 문장마다 뜻이 달라지지 않는지 작가가 봐야 해서 모두 적용하는 단추는 두지 않는다.
 * 점수도 매기지 않는다. 정해 둔 몇 가지만 찾으므로, 찾지 못했다고 잘 쓴 글이라 말할 수 없다.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STORY_BUTTON_CLASS } from "../ai/story-workspace-ui";
import { creatorRestStatusText } from "../creator-rest-status-i18n";
import { suggestStoryPolish } from "./story-prose-polish";
import {
  applyWritingPolishSuggestion,
  diffWritingWords,
  isWritingPolishApplicable,
  type WritingPolishRuleId,
  type WritingPolishSuggestion,
} from "./studio-writing-polish";

/** 한 번에 보여 주는 문장 수. */
const PAGE = 20;

interface UndoStep {
  readonly before: string;
  readonly after: string;
}

export function StudioWritingPolishPanel({ text, onApplyText }: {
  readonly text: string;
  /** 문장 하나를 고친 본문 전체를 넘긴다. */
  readonly onApplyText: (nextText: string) => void;
}): ReactElement {
  const bt = useBilingual("StudioWritingPolishPanel");
  const korean = useI18n((state) => state.lang === "ko");
  const scanned = useDeferredValue(text);
  const suggestions = useMemo(() => suggestStoryPolish(scanned), [scanned]);
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [undoSteps, setUndoSteps] = useState<readonly UndoStep[]>([]);
  const [missedText, setMissedText] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const nextFocus = useRef<number | null>(null);

  const open = useMemo(() => suggestions.filter((item) => !ignored.has(item.id)), [suggestions, ignored]);
  const hiddenCount = suggestions.length - open.length;
  const lastStep = undoSteps.at(-1);
  // 고친 뒤 직접 쓴 글이 있으면 되돌리기가 그 글까지 지우므로 막는다.
  const canUndo = lastStep?.after === text;

  // 누른 단추는 목록에서 사라진다. 다음 문장으로 초점을 옮기되, 그사이 다른 곳을 누른 작가의 초점은 빼앗지 않는다.
  useEffect(() => {
    const index = nextFocus.current;
    if (index === null) return;
    nextFocus.current = null;
    const active = document.activeElement;
    const focusKept = active !== null && active !== document.body && !active.matches(":disabled");
    if (focusKept && !listRef.current?.contains(active)) return;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("[data-polish-apply]");
    (buttons?.[Math.min(index, buttons.length - 1)] ?? statusRef.current)?.focus();
  }, [open, limit]);

  const labels: Readonly<Record<WritingPolishRuleId, string>> = {
    "redundant-pair": bt("겹친 말", "Repeated meaning"),
    "double-passive": bt("이중 피동", "Double passive"),
    "verbose-phrase": bt("늘어진 표현", "Wordy phrase"),
    "nominal-ending": bt("‘것이다’로 끝난 문장", "Sentence ending in “geosida”"),
    "filler-opener": bt("첫머리 군말", "Filler opening"),
    "repeated-intensifier": bt("겹친 강조", "Repeated emphasis"),
    "duplicate-sentence": bt("똑같은 문장", "Repeated sentence"),
    "long-sentence-split": bt("긴 문장", "Long sentence"),
  };

  const replaceText = (after: string) => {
    setUndoSteps((steps) => [...steps, { before: text, after }]);
    setMissedText(null);
    onApplyText(after);
  };

  const apply = (picked: WritingPolishSuggestion, index: number) => {
    // 목록은 한 박자 늦게 새로 찾으므로, 앞 문장이 바뀌어 자리가 밀렸으면 지금 본문에서 다시 찾는다.
    const current = isWritingPolishApplicable(text, picked)
      ? picked
      : suggestStoryPolish(text).find((item) => item.id === picked.id);
    if (!current) {
      setMissedText(text);
      return;
    }
    nextFocus.current = index;
    replaceText(applyWritingPolishSuggestion(text, current));
  };

  const undo = () => {
    if (!lastStep || !canUndo) return;
    nextFocus.current = 0;
    setUndoSteps((steps) => steps.slice(0, -1));
    onApplyText(lastStep.before);
  };

  const status = missedText === text
    ? creatorRestStatusText("creatorRest.status.writingPolish.staleSuggestion", "본문이 그사이 바뀌어 고치지 않았어요. 새로 찾은 제안을 봐 주세요.")
    : open.length > 0
      ? bt("고쳐 볼 문장 {count}개", "Sentences to look at: {count}").replace("{count}", String(open.length))
      : !scanned.trim()
        ? bt("본문을 쓰면 고쳐 볼 문장을 여기에 보여 드려요.", "Write some text and sentences to look at will appear here.")
        : !/[가-힣]/u.test(scanned)
          ? bt("한국어로 쓴 글에서만 찾아요.", "Only Korean text is checked.")
          : hiddenCount > 0
            ? bt("남은 제안이 없어요.", "No suggestions left.")
            : creatorRestStatusText("creatorRest.status.writingPolish.empty", "고쳐 볼 문장을 찾지 못했어요. 정해 둔 몇 가지만 찾으니 글을 평가한 결과는 아니에요.");

  return (
    <div className="flex flex-col gap-2 text-xs [overflow-wrap:anywhere] [word-break:keep-all]">
      <p className="leading-relaxed text-fg-3">
        {bt(
          "지문에서 겹친 말, 이중 피동, 긴 문장, 똑같은 문장을 찾아요. AI를 쓰지 않고 정해진 규칙으로만 찾으며, 적용을 눌러야 본문이 바뀌어요. 따옴표 안의 대사와 ‘이름: 대사’ 줄은 건너뛰어요. 일부러 쓴 표현이면 무시하세요.",
          "Finds repeated meanings, double passives, long sentences and repeated sentences in the narration. It uses fixed rules, not AI, and your text changes only when you select Apply. Lines in quotation marks and “Name: line” dialogue are skipped. Ignore anything you wrote on purpose.",
        )}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p ref={statusRef} role="status" tabIndex={-1} className="min-w-[min(100%,10rem)] flex-1 font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{status}</p>
        <button type="button" className={STORY_BUTTON_CLASS} disabled={!canUndo} onClick={undo}>
          {bt("방금 고친 것 되돌리기", "Undo last change")}
        </button>
      </div>
      {open.length > 0 ? (
        <ul ref={listRef} className="flex flex-col gap-2">
          {open.slice(0, limit).map((item, index) => (
            <li key={`${item.id}:${open.slice(0, index).filter((other) => other.id === item.id).length}`} className="flex flex-col gap-1.5 rounded border border-line p-2">
              <p className="font-semibold text-fg-2">{item.ruleIds.map((ruleId) => labels[ruleId]).join(" · ")}</p>
              <SentenceChange item={item} beforeLabel={bt("지금", "Now")} afterLabel={bt("고치면", "After")} />
              {korean ? <p className="leading-relaxed text-fg-3">{item.reason}</p> : null}
              <div className="flex flex-wrap gap-1">
                <button type="button" data-polish-apply className={STORY_BUTTON_CLASS} onClick={() => apply(item, index)}>
                  {item.suggested ? bt("적용", "Apply") : bt("빼기", "Remove")}
                </button>
                <button type="button" className={STORY_BUTTON_CLASS} onClick={() => {
                  nextFocus.current = index;
                  setIgnored((previous) => new Set(previous).add(item.id));
                }}>
                  {bt("무시", "Ignore")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {open.length > limit || hiddenCount > 0 ? (
        <div className="flex flex-wrap gap-1">
          {open.length > limit ? (
            <button type="button" className={STORY_BUTTON_CLASS} onClick={() => {
              nextFocus.current = limit;
              setLimit(limit + PAGE);
            }}>
              {bt("더 보기 ({count}개)", "Show more ({count})").replace("{count}", String(open.length - limit))}
            </button>
          ) : null}
          {hiddenCount > 0 ? (
            <button type="button" className={STORY_BUTTON_CLASS} onClick={() => {
              nextFocus.current = 0;
              setIgnored(new Set());
            }}>
              {bt("무시한 제안 {count}개 다시 보기", "Show {count} ignored").replace("{count}", String(hiddenCount))}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** 빠지는 말은 줄을 긋고, 새로 들어가는 말은 밑줄로 짚는다. */
function SentenceChange({ item, beforeLabel, afterLabel }: {
  readonly item: WritingPolishSuggestion;
  readonly beforeLabel: string;
  readonly afterLabel: string;
}): ReactElement {
  const parts = diffWritingWords(item.original, item.suggested);
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 text-sm leading-relaxed">
      <dt className="text-xs leading-relaxed text-fg-3">{beforeLabel}</dt>
      <dd lang="ko" className="text-fg-2">
        {parts.map((part, index) => part.type === "added" ? null
          : part.type === "removed" ? <del key={index} className="text-bad">{part.text}</del>
            : <span key={index}>{part.text}</span>)}
      </dd>
      {item.suggested ? (
        <>
          <dt className="text-xs leading-relaxed text-fg-3">{afterLabel}</dt>
          <dd lang="ko" className="text-fg">
            {parts.map((part, index) => part.type === "removed" ? null
              : part.type === "added" ? <ins key={index} className="font-semibold decoration-accent underline-offset-4">{part.text}</ins>
                : <span key={index}>{part.text}</span>)}
          </dd>
        </>
      ) : null}
    </dl>
  );
}
