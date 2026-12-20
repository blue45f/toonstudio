import { useEffect, useRef, type KeyboardEvent } from "react";

const buttonClass = "min-h-11 rounded-lg border border-line px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent";

export function StoryStructureMapChangePreview({ text, actionLabel, onConfirm, onCancel }: {
  readonly text: string;
  readonly actionLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== cancel.current) returnTo.current = active;
    cancel.current?.focus();
  }, []);
  function discard() {
    onCancel();
    returnTo.current?.focus();
  }

  function cancelOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    discard();
  }

  return (
    <div role="group" aria-label="변경 미리보기" className="grid gap-2 rounded-lg border border-warn bg-panel p-3">
      <p role="status" className="text-sm text-fg">{text}</p>
      <div className="flex flex-wrap gap-2">
        <button ref={cancel} type="button" className={buttonClass} onClick={discard} onKeyDown={cancelOnEscape}>취소</button>
        <button type="button" className={`${buttonClass} border-warn`} onClick={onConfirm} onKeyDown={cancelOnEscape}>{actionLabel}</button>
      </div>
    </div>
  );
}
