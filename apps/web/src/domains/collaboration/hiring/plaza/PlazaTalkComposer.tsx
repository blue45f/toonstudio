/**
 * 대화 입력 줄: 범위 문장 → (초안 묻기·예시 막음) → 입력 + [보내기] 한 줄 묶음.
 * [보내기] 글이 범위를 말한다. 초안이 들어오면 범위 문장을 한 번 낭독한다(보내지 않는다).
 * 폰에서 입력에 초점이 있으면 입력 줄이 화면 키보드(visualViewport) 바로 위에 붙는다.
 */

import { Send } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RefObject } from "react";

import { requestAuthModalOpen } from "@/shared/lib/auth-modal-intent";

import { usePlazaCopy } from "./plaza-copy";
import { plazaPrimaryProps } from "./plaza-primary-action";
import { usePlazaStore } from "./plaza-store";
import type { PlazaTalkDraft } from "./plaza-store";
import type { PlazaActor, PlazaLiveness, PlazaPrimaryId } from "./plaza-types";

export const PLAZA_MESSAGE_MAX = 280;

export interface PlazaTalkComposerProps {
  readonly scope: "post" | "all";
  readonly actor: PlazaActor;
  readonly liveness: PlazaLiveness;
  readonly primaryId: PlazaPrimaryId | null;
  readonly onSend: (text: string, senderName: string) => void;
}

type DraftTarget = { readonly id: string | null; readonly provenance: "server" | "example" | null };

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";

/** 폰에서 입력 줄을 화면 키보드 위에 붙인다. React 다시 그리기 없이 style만 쓴다. */
function useKeyboardDock(rowRef: RefObject<HTMLDivElement | null>, focused: boolean) {
  useEffect(() => {
    const row = rowRef.current;
    const viewport = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!row || !viewport || !focused) return;
    const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;
    if (!narrow) return;
    const place = () => {
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      row.style.setProperty("--plaza-kb-offset", `${Math.round(covered)}px`);
    };
    place();
    viewport.addEventListener("resize", place);
    viewport.addEventListener("scroll", place);
    return () => {
      viewport.removeEventListener("resize", place);
      viewport.removeEventListener("scroll", place);
      row.style.removeProperty("--plaza-kb-offset");
    };
  }, [rowRef, focused]);
}

export function PlazaTalkComposer({ scope, actor, liveness, primaryId, onSend }: PlazaTalkComposerProps) {
  const { pc } = usePlazaCopy();
  const talkDraft = usePlazaStore((state) => state.talkDraft);
  const clearTalkDraft = usePlazaStore((state) => state.clearTalkDraft);
  const setTalkHasText = usePlazaStore((state) => state.setTalkHasText);
  const announce = usePlazaStore((state) => state.announce);
  const [text, setText] = useState("");
  const [target, setTarget] = useState<DraftTarget | null>(null);
  const [waiting, setWaiting] = useState<{ text: string; target: DraftTarget } | null>(null);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  useKeyboardDock(rowRef, focused);

  const scopeSentence = pc(scope === "post" ? "talk.public" : "talk.publicAll");

  const placeDraft = (draftText: string, draftTarget: DraftTarget) => {
    setText(draftText);
    setTarget(draftTarget);
    setWaiting(null);
    announce(scopeSentence);
    const input = inputRef.current;
    if (input) {
      input.focus();
      requestAnimationFrame(() => input.setSelectionRange(draftText.length, draftText.length));
    }
  };

  const receiveDraft = useEffectEvent((draft: PlazaTalkDraft) => {
    if (usePlazaStore.getState().talkDraft !== draft) return;
    const draftTarget: DraftTarget = { id: draft.targetId, provenance: draft.targetProvenance };
    clearTalkDraft();
    if (text.trim().length === 0) placeDraft(draft.text, draftTarget);
    else setWaiting({ text: draft.text, target: draftTarget });
  });
  useEffect(() => {
    if (talkDraft) receiveDraft(talkDraft);
  }, [talkDraft]);

  const hasText = text.trim().length > 0;
  useEffect(() => {
    setTalkHasText(hasText);
  }, [hasText, setTalkHasText]);
  useEffect(() => () => setTalkHasText(false), [setTalkHasText]);

  const toExample = target?.provenance === "example";
  const blockedReason = liveness === "offline" ? pc("live.offline") : liveness === "down" ? pc("live.down") : null;
  const tooShort = text.trim().length < 2;
  const disabled = toExample || blockedReason !== null || liveness === "loading" || tooShort;
  const guest = actor.userId === null;

  const send = () => {
    if (disabled) return;
    if (guest) {
      requestAuthModalOpen({ reason: "protected-action", source: "plaza-talk" });
      return;
    }
    const senderName = actor.displayName?.trim() || pc("self.fallbackName", { id: actor.userId?.slice(0, 4) ?? "" });
    onSend(text.trim(), senderName);
    setText("");
    setTarget(null);
  };

  const clearDraft = () => {
    setText("");
    setTarget(null);
    inputRef.current?.focus();
  };

  const primary = plazaPrimaryProps(primaryId, "talk-send");
  const showCounter = focused || text.length >= 200;

  return (
    <div className="flex flex-col gap-2 [word-break:keep-all]" data-plaza-talk-composer>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-fg-2 [word-break:keep-all]" data-plaza-talk-scope-note>
          {scopeSentence}
        </p>
        {showCounter ? (
          <span
            data-plaza-talk-counter=""
            className={`shrink-0 text-xs tabular-nums ${text.length >= 250 ? "font-medium text-warn" : "text-fg-3"}`}
          >
            {text.length}/{PLAZA_MESSAGE_MAX}
          </span>
        ) : null}
      </div>
      {waiting ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2" role="status">
          {pc("talk.draftAsk")}
          <button type="button" className={`min-h-11 rounded-lg border border-line px-3 text-sm text-fg hover:bg-card ${FOCUS}`} onClick={() => placeDraft(waiting.text, waiting.target)}>
            {pc("talk.draftInsert")}
          </button>
        </p>
      ) : null}
      {toExample ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2" data-plaza-talk-example-block>
          {pc("talk.exampleNoSend")}
          <button type="button" className={`min-h-11 rounded-lg px-2 text-sm text-fg underline-offset-4 hover:underline ${FOCUS}`} onClick={clearDraft}>
            {pc("talk.clearDraft")}
          </button>
        </p>
      ) : null}
      {blockedReason ? <p className="text-xs text-fg-2">{blockedReason}</p> : null}
      {guest ? <p className="text-xs text-fg-3">{pc("talk.loginSend")}</p> : null}
      <div
        ref={rowRef}
        data-plaza-talk-row
        className="sticky bottom-[max(var(--site-bottom-tabs-height,0px),var(--plaza-kb-offset,0px))] z-10 -mx-1 flex items-center gap-2 bg-canvas px-1 py-2 md:static md:mx-0 md:bg-transparent md:px-0 md:py-0"
      >
        <input
          ref={inputRef}
          data-plaza-talk-input
          type="text"
          value={text}
          maxLength={PLAZA_MESSAGE_MAX}
          aria-label={pc("tab.talk")}
          placeholder={pc("talk.ph")}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value.trim().length === 0) setTarget(null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && e.nativeEvent.keyCode !== 229) {
              e.preventDefault();
              send();
            }
          }}
          className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 text-sm text-fg placeholder:text-fg-3 ${FOCUS}`}
        />
        <button
          type="button"
          data-testid="plaza-send-message-btn"
          data-plaza-primary={primary["data-plaza-primary"]}
          aria-disabled={disabled || undefined}
          disabled={disabled}
          onClick={send}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 ${primary.className} ${FOCUS}`}
        >
          <Send className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          {pc(scope === "post" ? "talk.sendPost" : "talk.sendAll")}
        </button>
      </div>
    </div>
  );
}
