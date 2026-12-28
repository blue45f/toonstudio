import { useRef, useState } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryDraft } from "./story-continuation";

export function StudioDraftCollection({ drafts }: { readonly drafts: readonly { label: string; draft: StoryDraft }[] }) {
  const t = useBilingual("StudioNextEpisodeDraft");
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; copied: boolean } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const count = drafts.length;
  if (!count) return null;
  const text = open ? drafts.map(({ label, draft }) => `[${label}] ${draft.title}\n\n${draft.body}`).join("\n\n────────\n\n") : "";
  const copyAll = async () => {
    const copied = await copyText(text);
    if (area.current?.value !== text) return;
    if (!copied) {
      area.current.focus();
      area.current.select();
    }
    setFeedback({ text, copied });
  };
  return <div className="min-w-0 space-y-2">
    <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 h-auto whitespace-normal py-2" })} aria-expanded={open}
      onClick={() => { setOpen(!open); setFeedback(null); }}>
      {open ? t("모아 보기 접기", "Hide drafts") : count === 1 ? t("초안 복사 준비", "Prepare to copy") : t(`초안 ${count}개 모아 보기`, `View all ${count} drafts`)}
    </button>
    {open && <>
      <textarea ref={area} className="mt-1 block min-h-44 max-h-[50svh] w-full min-w-0 rounded-lg border border-line-strong bg-panel px-3 py-2 text-sm leading-6 text-fg focus-visible:outline-2 focus-visible:outline-accent" rows={10} readOnly value={text}
        aria-label={t("모아 둔 초안", "Collected drafts")} />
      <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 h-auto whitespace-normal py-2" })} onClick={() => { void copyAll(); }}>
        {count === 1 ? t("초안 복사", "Copy draft") : t("초안 모두 복사", "Copy all drafts")}
      </button>
      {feedback?.text === text && <p role="status" className="text-sm text-fg">
        {feedback.copied
          ? t(`초안 ${count}개를 복사했어요.`, `Copied ${count} drafts.`)
          : t("자동 복사가 안 돼서 전체를 선택했어요. 직접 복사해 주세요.", "The drafts are selected. Copy the text manually.")}
      </p>}
    </>}
  </div>;
}
