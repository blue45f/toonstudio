import { useMemo, useState } from "react";
import { StudioPanelCountInput } from "../StudioPanelCountInput";
import { planStoryCutCount, storyCutCountSource } from "./story-cut-count";
import type { PlotrDocumentState } from "./story-beat-types";
import type { useStoryDocumentReplacement } from "./use-story-document-replacement";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";

/** 이미 정리한 반응 컷 번호는 합칠 범위에 다시 표시하지 않는다. */
function joinedPanelNumbers(first: number, last: number, removed: readonly number[]) {
  let start = first;
  const ranges: string[] = [];
  for (const stop of [...removed.filter(i => first < i && i < last), last + 1]) {
    if (start < stop) ranges.push(start + 1 === stop ? String(stop) : `${start + 1}–${stop}`);
    start = stop + 1;
  }
  return ranges.join(", ");
}

export function StoryCutCountEditor({ document, replace, read }: {
  readonly document: PlotrDocumentState;
  readonly replace: ReturnType<typeof useStoryDocumentReplacement>["replace"];
  readonly read: () => PlotrDocumentState;
}) {
  const t = useBilingual("StoryCutCountEditor");
  const ko = useI18n(state => state.lang).startsWith("ko");
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const current = document.cuts.length;
  const count = value ?? String(current);
  const target = Number(count);
  const source = useMemo(() => open ? storyCutCountSource(document.cuts) : null, [document.cuts, open]);
  const preview = useMemo(() => !open || target === current ? null : planStoryCutCount(document, target, ko), [document, open, current, target, ko]);
  const apply = async () => {
    if (!preview) return;
    const applied = await replace(previous => ({ ...previous, cuts: preview.cuts }), () => read() === document);
    if (applied) setValue(null);
    setMessage(applied
      ? t(`${target}컷으로 조절했어요. 위쪽 ‘이전 콘티 복원’으로 되돌릴 수 있어요.`, `Adjusted to ${target} panels. Use Restore previous storyboard above to undo.`)
      : t("콘티가 바뀌었거나 백업할 수 없어요. 저장 상태를 확인해 주세요.", "The storyboard changed or couldn’t be backed up. Check the save status."));
  };
  if (!current) return null;
  return <section className="min-w-0 space-y-2 [word-break:keep-all]" aria-label={t("콘티 컷 수", "Storyboard panel count")}>
    <button type="button" aria-expanded={open} className={buttonClass({ variant: "outline", className: "min-h-11" })}
      onClick={() => { setOpen(!open); setValue(null); setMessage(""); }}>
      {t(`콘티 컷 수 조절 · ${current}컷`, `Adjust storyboard · ${current} panels`)}
    </button>
    {source && <div className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3 text-sm text-fg">
      <StudioPanelCountInput label={t("콘티의 목표 컷 수", "Target storyboard count")}
        min={source.min} max={source.max} current={current} count={count}
        onChange={next => { setValue(next); setMessage(""); }} />
      <p className="text-xs leading-relaxed text-fg-2">
        {t(`대본은 그대로 두고 반응 컷을 더하거나 같은 장면의 글 콘티를 합쳐요. 그림과 3D 배치, 참조한 컷과 서로 다른 효과선을 남기려면 최소 ${source.min}컷이 필요해요.`,
          `Keep the script intact. Add reactions or join text panels in the same scene. Keep at least ${source.min} panels to preserve art, 3D layouts, references and distinct line effects.`)}
      </p>
      {preview && <ol className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line p-2 [overflow-wrap:anywhere]" aria-label={t("콘티 변경 미리보기", "Preview storyboard changes")}>
        {preview.removed.map(i => <li key={document.cuts[i]?.id}>
          <b>{t(`${i + 1}컷 반응 정리`, `Remove reaction ${i + 1}`)}</b> {document.cuts[i]?.actionSummary}
        </li>)}
        {preview.origins.map(({ inserted, first, last }, i) => {
          if (!inserted && first === last) return null;
          const numbers = joinedPanelNumbers(first, last, preview.removed);
          return <li key={preview.cuts[i]?.id}>
            <b>{inserted ? t(`${i + 1}컷 추가`, `Add panel ${i + 1}`)
              : t(`${numbers}컷 합침`, `Join panels ${numbers}`)}</b> {preview.cuts[i]?.actionSummary}
          </li>;
        })}
      </ol>}
      {!preview && Number.isInteger(target) && target >= source.min && target <= source.max && target !== current &&
        <p role="alert">{t("합친 컷의 대사나 길이가 한도를 넘어요. 컷 수를 늘려 주세요.", "The merged dialogue or duration is too long. Increase the panel count.")}</p>}
      <button type="button" disabled={!preview} onClick={() => void apply()} className={buttonClass({ className: "min-h-11 whitespace-normal" })}>
        {t("이전 콘티 보관 후 적용", "Back up storyboard and apply")}
      </button>
      {message && <p role="status">{message}</p>}
    </div>}
  </section>;
}
