import { EyeOff, Lock, Layers, Paintbrush } from "lucide-react";
import { elementLabel } from "./element-label";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 한국어 화면이 종류 이름을 따로 적지 않는 요소의 영어 이름. */
const OTHER_TYPES_EN: Readonly<Record<string, string>> = {
  frame: "Cut", sticker: "Sticker", focusLines: "Focus lines", speedLines: "Speed lines", adjustment: "Adjustment",
};

export function StudioEditTargetSummary({ model }: { model: StudioInspectorAsideModel }) {
  const bt = useBilingual("studio.editTarget");
  const selected = model.selected;
  const hidden = selected ? model.localHiddenElementIds.has(selected.id) || isEffectivelyHidden(selected, model.groups) : false;
  const locked = selected ? isEffectivelyLocked(selected, model.groups) : false;
  const type = !selected ? bt("선택 없음", "Nothing selected") : selected.type === "image" ? bt("이미지", "Image") : selected.type === "draw" ? bt("벡터", "Vector") : selected.type === "text" ? bt("텍스트", "Text") : selected.type === "bubble" ? bt("말풍선", "Balloon") : bt(selected.type, OTHER_TYPES_EN[selected.type] ?? selected.type);
  const mask = model.layerMaskPaintActive;
  return <section aria-label={bt("현재 편집 문맥", "What you are editing")} data-studio-edit-target="true" className="shrink-0 rounded-lg border border-line bg-panel px-3 py-2">
    <div className="flex items-center gap-2 text-[13px] font-semibold text-fg">
      {locked ? <Lock size={16} aria-hidden /> : hidden ? <EyeOff size={16} aria-hidden /> : <Paintbrush size={16} aria-hidden />}
      <span className="min-w-0 flex-1 truncate">{mask ? bt("마스크 편집 중", "Editing the mask") : selected ? formatI18nTemplate(bt("선택: {name}", "Selected: {name}"), { name: elementLabel(selected) }) : model.inspectorDrawing ? bt("새 획 그리기", "Drawing a new stroke") : bt("편집할 대상을 선택하세요", "Select something to edit")}</span>
      <span className="text-xs font-normal text-fg-2">{type}</span>
    </div>
    {locked || hidden ? <p role="status" className="mt-1 text-xs leading-relaxed text-warn">{locked ? bt("선택한 레이어나 상위 그룹이 잠겨 있어요.", "The selected layer or its group is locked.") : bt("선택한 레이어가 숨겨져 있어요.", "The selected layer is hidden.")}{bt(" 레이어에서 상태를 확인하세요.", " Check it in Layers.")}</p> : null}
    <button type="button" className="mt-1 inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-xs text-fg-2 hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11"
      onClick={() => model.changeInspectorLayout({ ...model.inspectorLayout, primary: "layers" })}><Layers size={14} aria-hidden />{bt("레이어 확인", "Check layers")}</button>
  </section>;
}
