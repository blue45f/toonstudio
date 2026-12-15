import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MAX_MANUSCRIPT_CHARACTERS } from "./story-manuscript-import";
import type { ScanStep } from "./use-story-pdf-scans";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
const TEXT = "text-sm text-fg [word-break:keep-all] [overflow-wrap:anywhere]";

export function StoryPdfScanPanel({ step, onCancel }: { step: ScanStep; onCancel: () => void }) {
  const t = useBilingual("studio.storyImport");
  const start = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => step.kind === "review" ? step.result.text : "");
  useLayoutEffect(() => {
    if (step.kind === "choice") start.current?.focus();
    else editor.current?.focus();
  }, [step]);
  return (
    <div className="min-w-0 space-y-2" role="group" aria-label={t("스캔 원고 가져오기", "Import scanned pages")}>
      {step.kind === "choice" ? (
        <>
          <p className={TEXT}>{t("텍스트가 없는 쪽", "Pages without text")} · {step.pages.join(", ")}</p>
          <p className={TEXT}>{t(
            "원고를 전송하지 않고 이 기기에서 가로쓰기를 읽어요. 처음에는 인식 모델 약 25MB를 받아요. 읽은 뒤 내용을 확인할 수 있어요.",
            "Read horizontal text on this device without uploading the manuscript. The first run downloads about 25 MB of models. Review the text before applying it.",
          )}</p>
          <div className="flex flex-wrap gap-2">
            <button ref={start} type="button" className={BUTTON} onClick={() => step.accept("recognize")}>
              {t("기기에서 글자 인식", "Recognize text on device")}
            </button>
            {step.hasText && <button type="button" className={BUTTON} onClick={() => step.accept("text-only")}>
              {t("스캔 쪽을 빼고 가져오기", "Import without scanned pages")}
            </button>}
            <button type="button" className={BUTTON} onClick={onCancel}>{t("원고 그대로 두기", "Keep current manuscript")}</button>
          </div>
        </>
      ) : (
        <>
          <p className={TEXT}>{t("인식을 시도한 쪽", "Pages processed")} · {step.result.scannedPages.join(", ")}</p>
          {step.result.unreadPages.length > 0 && <p className={TEXT}>
            {t("글자를 읽지 못한 쪽", "No text recognized on pages")} · {step.result.unreadPages.join(", ")}
          </p>}
          {step.result.uncertainPages.length > 0 && <p className={TEXT}>
            {t("글자가 틀리거나 빠질 수 있는 쪽", "Pages with uncertain or missing text")} · {step.result.uncertainPages.join(", ")}
          </p>}
          <textarea ref={editor} className="block min-h-36 w-full min-w-0 rounded-lg border border-line bg-panel p-3 text-base text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={t("가져올 전체 원고", "Full manuscript to import")} spellCheck={false}
            value={text} onChange={(event) => setText(event.target.value)} />
          {text.length > MAX_MANUSCRIPT_CHARACTERS && <p role="alert" className={TEXT}>
            {t("원고를 20만 자 이내로 줄여 주세요.", "Shorten the manuscript to 200,000 characters.")}
          </p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={!text.trim() || text.length > MAX_MANUSCRIPT_CHARACTERS}
              onClick={() => step.accept(text)}>{t("검토한 원고 적용", "Apply reviewed manuscript")}</button>
            <button type="button" className={BUTTON} onClick={onCancel}>{t("원고 그대로 두기", "Keep current manuscript")}</button>
          </div>
        </>
      )}
    </div>
  );
}
