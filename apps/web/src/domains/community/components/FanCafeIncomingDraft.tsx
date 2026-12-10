import { useId, useState } from "react";
import { ArrowDownToLine, Check, X } from "lucide-react";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { FAN_CAFE_POST_TEXT_MAX_LENGTH, FAN_CAFE_POST_TITLE_MAX_LENGTH } from "./fan-cafe-constants";
import { isValidIncomingFanCafeDraft, type IncomingFanCafeDraft } from "./fan-cafe-incoming-draft-model";
import { BoardManuscriptTools } from "./BoardManuscriptTools";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("creationShare", ko, en);
const fieldClass = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
export function FanCafeIncomingDraft({ incoming, blocked, applied, onApply, onChange }: {
  readonly incoming: IncomingFanCafeDraft;
  readonly blocked: boolean;
  readonly applied: boolean;
  readonly onApply: (draft: IncomingFanCafeDraft) => void;
  readonly onChange?: (draft: IncomingFanCafeDraft) => void;
}) {
  useBilingualI18nRevision();
  const countId = useId();
  const [localDraft, setLocalDraft] = useState(incoming);
  const candidate = onChange ? incoming : localDraft;
  const { title, text, images } = candidate;
  function edit(patch: Partial<Pick<IncomingFanCafeDraft, "title" | "text" | "images">>): void {
    const next = { ...candidate, ...patch };
    if (onChange) onChange(next);
    else setLocalDraft(next);
  }
  const valid = isValidIncomingFanCafeDraft(candidate);
  if (applied) return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-line bg-panel p-4 text-sm text-fg">
      <Check size={18} aria-hidden="true" />
      {bi("작성 화면으로 가져왔어요. 내용을 확인한 뒤 글 올리기를 눌러 주세요.", "Imported into the composer. Review it, then choose Post.")}
    </div>
  );
  return (
    <section aria-label={bi("공유할 창작 초안", "Creative draft to share")} className="space-y-3 rounded-xl border border-accent/40 bg-panel p-4 [word-break:keep-all]">
      <h3 className="text-base font-semibold text-fg">{bi("공유할 내용 고르기", "Choose what to share")}</h3>
      <p className="text-sm leading-6 text-fg-2">{bi("원본은 그대로 두고 이 글에 올릴 제목·내용·이미지를 골라 주세요.", "Keep your original and choose the title, text, and images for this post.")}</p>
      <label className="block space-y-1 text-sm text-fg">
        <span>{bi("공유 제목", "Post title")}</span>
        <input className={fieldClass} value={title} maxLength={100} aria-label={bi("공유 제목", "Post title")}
          aria-describedby={countId + "-title"} onChange={(event) => edit({ title: event.target.value })} />
        <span id={countId + "-title"} className="block text-xs text-fg-2">{title.length} / {FAN_CAFE_POST_TITLE_MAX_LENGTH}</span>
      </label>
      <label className="block space-y-1 text-sm text-fg">
        <span>{bi("공유할 본문", "Text to share")}</span>
        <textarea className={fieldClass + " min-h-40 resize-y"} value={text} maxLength={10_000} rows={7}
          aria-label={bi("공유할 본문", "Text to share")} aria-describedby={countId + "-text"} onChange={(event) => edit({ text: event.target.value })} />
        <span id={countId + "-text"} className="block text-xs text-fg-2">{text.length} / {FAN_CAFE_POST_TEXT_MAX_LENGTH}</span>
      </label>
      <BoardManuscriptTools text={text} onChange={(next) => edit({ text: next })} />
      {images.length > 0 && <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {images.map((image, index) => <div key={index} className="min-w-0 rounded-xl border border-line p-2">
          <img src={image} alt={bi("공유 이미지", "Image to share") + " " + (index + 1)} className="max-h-48 w-full object-contain" />
          <button type="button" onClick={() => edit({ images: images.filter((_, position) => position !== index) })}
            className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm text-fg-2">
            <X size={16} aria-hidden="true" />{bi("이 글에서 제외", "Exclude from this post")}
          </button>
        </div>)}
      </div>}
      {!valid && <p role="status" className="text-sm text-fg-2">{bi("제목은 2~80자, 본문은 2~1,200자로 골라 주세요. 원문을 자동으로 자르지 않아요.", "Choose a title of 2–80 characters and text of 2–1,200 characters. Your original is never truncated.")}</p>}
      {blocked && <p role="status" className="text-sm text-fg-2">{bi("작성 중이거나 복원할 글이 있으면 덮어쓰지 않아요. 기존 글을 먼저 확인해 주세요.", "An existing or recoverable draft will not be overwritten. Review that draft first.")}</p>}
      <button type="button" disabled={blocked || !valid} onClick={() => onApply(candidate)}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <ArrowDownToLine size={16} aria-hidden="true" />{bi("작성 화면으로 가져오기", "Import into composer")}
      </button>
    </section>
  );
}
