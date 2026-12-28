import { Compass, Download, PanelTopOpen } from "lucide-react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type ScriptPlanAction = "chapter" | "replace" | "append";

export function StudioScriptPlanActions({
  current, chapterCount, target, focused, preferAppend, insertBefore, available, pending, setPending, onApply, onExport, onUndo,
}: {
  readonly current: number;
  readonly insertBefore: number | null;
  readonly available: number;
  readonly chapterCount: number;
  readonly target: number | null;
  readonly focused: boolean;
  readonly preferAppend: boolean;
  readonly pending: ScriptPlanAction | null;
  readonly setPending: (action: ScriptPlanAction | null) => void;
  readonly onApply: (action: ScriptPlanAction) => void;
  readonly onExport: () => void;
  readonly onUndo?: () => void;
}) {
  const t = useBilingual("StudioScriptPlanActions");
  const separate = chapterCount > 0 && chapterCount < current;
  const primary = separate ? "chapter" : preferAppend ? "append" : "replace";
  const actions: ScriptPlanAction[] = separate ? ["chapter", "append", "replace"]
    : preferAppend ? ["append", "replace"] : ["replace", "append"];
  const labels = {
    chapter: t("이 회차만 다시 나누기", "Replan this chapter"),
    append: insertBefore === null ? t("기존 계획 뒤에 추가", "Append to current plan")
      : t("회차 순서대로 추가", "Insert in chapter order"),
    replace: separate ? t("작품 전체 계획 교체", "Replace entire plan")
      : focused ? t("새 컷 계획으로 교체", "Replace with the new plan") : t("컷 계획으로 적용", "Apply as panel plan"),
  };
  const request = (action: ScriptPlanAction) => {
    if (action === "append" ? chapterCount > 0 || available > 0 : current > 0) setPending(action);
    else onApply(action);
  };
  const confirmLabel = {
    chapter: t("이 회차만 교체", "Replace this chapter"),
    replace: t("확인하고 교체", "Confirm replacement"),
    append: chapterCount === 0 ? t("새 컷 따로 추가", "Add separate panels") : t("한 번 더 추가", "Append again"),
  };
  const appendWarning = chapterCount === 0
    ? t(`연결할 수 있는 기존 ${available}컷이 있어요. 같은 대본이라면 위에서 컷을 연결하세요. 따로 ${target}컷을 더 넣을까요?`,
      `${available} existing panels can be linked above. Add ${target} new panels separately?`)
    : t(`이 회차가 이미 ${chapterCount}컷 있어요. 같은 대본을 ${target}컷으로 한 번 더 붙일까요?`,
      `This chapter already has ${chapterCount} panels. Append another ${target} from the same script?`);
  return <>
    <div className="mt-4 flex flex-wrap gap-2">
      {actions.map(action => (
        <button key={action} type="button" disabled={!target} onClick={() => request(action)}
          className={buttonClass({ variant: action === primary ? "solid" : "outline", className: "min-h-11 gap-2 whitespace-normal" })}>
          {action === "append" ? <PanelTopOpen size={16} aria-hidden="true" /> : <Compass size={16} aria-hidden="true" />}
          {labels[action]}
        </button>
      ))}
      {onUndo && <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
        onClick={onUndo}>{t("다시 나누기 취소", "Undo chapter replan")}</button>}
      <button type="button" disabled={!target} onClick={onExport} className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2 whitespace-normal" })}>
        <Download size={16} aria-hidden="true" /> {t("Writer Room JSON", "Writer Room JSON")}
      </button>
    </div>
    {pending && target !== null && <div role="group" aria-label={pending === "append" ? t("회차 중복 추가 확인", "Confirm repeating chapter") : t("컷 계획 교체 확인", "Confirm panel plan replacement")}
      className="mt-3 rounded-xl border border-warn/40 bg-warn/10 p-3 [word-break:keep-all]">
      <p className="text-sm leading-6 text-fg">{pending === "chapter"
        ? t(`이 회차의 ${chapterCount}컷을 ${target}컷으로 다시 나눌까요? 다른 회차 ${current - chapterCount}컷과 원고 그림은 그대로 남아요.`,
          `Replan this chapter from ${chapterCount} to ${target} panels? The other ${current - chapterCount} panels and artwork stay intact.`)
        : pending === "append" ? appendWarning
          : t(`작품 전체 ${current}컷을 이 대본의 ${target}컷으로 교체할까요? 회차별 대본과 원고 그림은 그대로 남아요.`,
            `Replace all ${current} panels with ${target} from this script? Scripts and artwork stay intact.`)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
          onClick={() => setPending(null)}>{t("취소", "Cancel")}</button>
        <button type="button" className={buttonClass({ className: "min-h-11" })} onClick={() => onApply(pending)}>
          {confirmLabel[pending]}
        </button>
      </div>
    </div>}
  </>;
}
