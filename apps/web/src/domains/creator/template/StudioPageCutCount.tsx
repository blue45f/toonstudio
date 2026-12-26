import { useState } from "react";
import { cutMergeRanges, cutRowIds, studioCutRows, type StudioCutCountRequest } from "../canvas/studio-cut-rows";
import { StudioPanelCountInput } from "../planning/StudioPanelCountInput";
import type { El } from "../studio-element-model";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioPageCutCount({ pageId, elements, height, disabled, onApply, onDone }: {
  readonly pageId: string;
  readonly elements: readonly El[];
  readonly height: number;
  readonly disabled: boolean;
  readonly onApply: (request: StudioCutCountRequest) => Promise<string | null>;
  readonly onDone: () => void;
}) {
  const bt = useBilingual("studio.cutCount");
  const { frames, available, top, stride } = studioCutRows(elements);
  const current = frames.length;
  const max = current + available;
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const count = value ?? String(current || 1);
  const target = Number(count);
  const valid = Number.isSafeInteger(target) && target >= 1 && target <= max && current !== target;
  const newHeight = Math.ceil(Math.max(height, top + stride * (target - current)));
  const ranges = cutMergeRanges(current, target).map(({ start, end }) => `${start + 1}–${end + 1}`).join(", ");
  const apply = async () => {
    if (!valid || busy || disabled) return;
    setBusy(true);
    setMessage("");
    try {
      const error = await onApply({ pageId, frameIds: cutRowIds(frames), target });
      if (error) { setMessage(error); return; }
      setValue(null);
      setMessage(bt(`${target}컷으로 바꿨어요. 실행 취소 한 번으로 되돌릴 수 있어요.`, `Changed to ${target} panels. Undo once to restore them.`));
      onDone();
    } catch {
      setMessage(bt("컷 수 조절을 마치지 못했어요. 페이지를 확인하고 다시 시도해 주세요.", "Couldn’t finish changing the panel count. Check the page and try again."));
    } finally {
      setBusy(false);
    }
  };
  return <details className="min-w-0 text-sm [word-break:keep-all]">
    <summary className="min-h-11 cursor-pointer content-center font-semibold text-fg">
      {bt(`컷 수 조절 · 현재 ${current}컷`, `Adjust panel count · ${current} now`)}
    </summary>
    {max > 0 && <fieldset disabled={disabled || busy} className="grid min-w-0 gap-2">
      <StudioPanelCountInput label={bt("이 페이지의 목표 컷 수", "Target panels on this page")} current={current}
        min={1} max={max} count={count} onChange={next => { setValue(next); setMessage(""); }} />
      <p className="text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]" aria-live="polite">
        {valid && target < current
          ? bt(`위에서부터 ${ranges}컷을 묶음별로 합쳐요. 사이 여백이 메워져 가려진 그림이 더 보일 수 있어요. 합칠 수 없는 컷이 있으면 그대로 둬요.`,
            `Merge panels ${ranges} in groups from the top. Filling gaps may reveal clipped art. If any group can’t merge, nothing changes.`)
          : valid
            ? bt(`맨 아래에 빈 컷 ${target - current}개를 더해요. 페이지 높이 ${height}px → ${newHeight}px`,
              `Add ${target - current} empty panels at the bottom. Page height ${height}px → ${newHeight}px`)
            : bt(`빈 컷을 더하거나 이웃한 컷을 합쳐요. 이 페이지에는 최대 ${max}컷까지 넣을 수 있어요.`, `Add empty panels or merge adjacent ones. Up to ${max} panels fit on this page.`)}
      </p>
      <button type="button" disabled={!valid} className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 whitespace-normal" })} onClick={() => void apply()}>
        {busy ? bt("조절 중…", "Adjusting…") : valid ? bt(`${target}컷으로 변경`, `Change to ${target} panels`) : bt("컷 수 변경", "Change panel count")}
      </button>
    </fieldset>}
    {!available && <p className="text-xs text-fg-2">{bt("페이지 높이 한도에 닿았어요. 컷을 더 넣으려면 새 페이지를 여세요.", "Page height limit reached. Add more panels on a new page.")}</p>}
    {message && <p role="status" className="mt-2 text-xs leading-relaxed text-fg">{message}</p>}
  </details>;
}
