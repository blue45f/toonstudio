import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryDraft } from "./story-continuation";

interface CollectedDraft {
  readonly label: string;
  readonly draft: StoryDraft;
  readonly panelPlan?: () => string | null;
}

function collectDrafts(drafts: readonly CollectedDraft[], withPanels: boolean) {
  const sections: string[] = [];
  for (const { label, draft, panelPlan } of drafts) {
    const plan = withPanels ? panelPlan?.() : null;
    if (withPanels && !plan) return { text: "", invalid: label };
    sections.push(`[${label}] ${draft.title}\n\n${draft.body}` + (plan ? `\n\n${plan}` : ""));
  }
  // textarea는 줄바꿈을 LF로 표시한다. 보관한 대본은 그대로 두고 복사할 문자열만 맞춘다.
  return { text: sections.join("\n\n────────\n\n").replace(/\r\n?/gu, "\n"), invalid: null };
}

export function StudioDraftCollection({ drafts }: { readonly drafts: readonly CollectedDraft[] }) {
  const t = useBilingual("StudioNextEpisodeDraft");
  const [view, setView] = useState<"closed" | "scripts" | "panels">("closed");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<"copied" | "selected" | "manual" | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const count = drafts.length;
  const open = view !== "closed";
  const withPanels = view === "panels";
  const { text, invalid } = useMemo(() => open ? collectDrafts(drafts, withPanels) : { text: "", invalid: null },
    [drafts, open, withPanels]);
  useLayoutEffect(() => {
    setFeedback(null);
    // 닫았거나 한 번이라도 고친 초안은 복사를 재시도하거나 편집기 초점을 옮기지 않는다.
    return () => request.current?.abort();
  }, [text]);
  const copyAll = async () => {
    if (busy) return;
    const initialFocus = document.activeElement;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFeedback(null);
    const ok = await copyText(text, controller.signal);
    setBusy(false);
    if (controller.signal.aborted || area.current?.value !== text) return;
    if (ok) setFeedback("copied");
    else if (document.activeElement === initialFocus || document.activeElement === document.body) {
      area.current.focus();
      area.current.select();
      setFeedback("selected");
    } else setFeedback("manual");
  };
  if (!count) return null;
  const action = buttonClass({ variant: "outline", className: "min-h-11 h-auto whitespace-normal py-2" });
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={action} aria-expanded={open} onClick={() => setView(open ? "closed" : "scripts")}>
        {open ? t("모아 보기 접기", "Hide drafts") : count === 1 ? t("초안 복사 준비", "Prepare to copy") : t(`초안 ${count}개 모아 보기`, `View all ${count} drafts`)}
      </button>
      {open && drafts.every(item => item.panelPlan) && <button type="button" className={action} onClick={() => setView(withPanels ? "scripts" : "panels")}>
        {withPanels ? t("대본만 보기", "Show scripts only") : t("컷 계획 함께 보기", "Include panel plans")}
      </button>}
    </div>
    {invalid !== null && <p role="alert" className="text-sm leading-6 text-fg">{t(
      `‘${invalid}’의 컷 계획을 만들 수 없어요. 대본과 컷 수를 확인하거나 ‘대본만 보기’를 눌러 원문을 복사하세요.`,
      `No panel plan for “${invalid}”. Check the script and target or choose “Show scripts only” to copy your text.`)}</p>}
    {open && invalid === null && <>
      <textarea ref={area} className="mt-1 block min-h-44 max-h-[50svh] w-full min-w-0 rounded-lg border border-line-strong bg-panel px-3 py-2 text-sm leading-6 text-fg focus-visible:outline-2 focus-visible:outline-accent" rows={10} readOnly value={text}
        aria-label={t("모아 둔 초안", "Collected drafts")} />
      <button type="button" className={action} disabled={busy} onClick={() => { void copyAll(); }}>
        {busy ? t("복사 중…", "Copying…") : withPanels ? t("대본과 컷 계획 복사", "Copy scripts and panel plans")
          : count === 1 ? t("초안 복사", "Copy draft") : t("초안 모두 복사", "Copy all drafts")}
      </button>
      {feedback && <p role="status" className="text-sm text-fg">
        {feedback === "copied" && (withPanels ? t(`대본 ${count}편과 컷 계획을 복사했어요.`, "Copied the scripts and panel plans.")
          : t(`초안 ${count}개를 복사했어요.`, `Copied ${count} drafts.`))}
        {feedback === "selected" && t("자동 복사가 안 돼서 전체를 선택했어요. 직접 복사해 주세요.", "The drafts are selected. Copy the text manually.")}
        {feedback === "manual" && t("자동 복사가 안 됐어요. 모아 둔 초안에서 직접 선택해 복사하세요.", "Select and copy the collected drafts manually.")}
      </p>}
    </>}
  </div>;
}
