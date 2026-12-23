import { useMemo } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioDialogueBubbleFitSection } from "../lettering/StudioDialogueBubbleFitSection";
import { StudioDialogueLengthBudgetSection } from "../lettering/StudioDialogueLengthBudgetSection";
import { StudioDialogueRegisterSection } from "../lettering/StudioDialogueRegisterSection";
import { previewDialogueBubbleFit } from "../lettering/studio-dialogue-bubble-fit";
import { previewDialogueLengthBudget } from "../lettering/studio-dialogue-length-budget";
import type { StudioLocalizationUnit } from "../localization/localization-workflow";

const PAGE_ID = "loc-page-1";

/** 같은 대사 목록에서 말풍선 맞춤, 번역 분량과 말투를 함께 점검한다. */
export default function StudioLocalizationDialogueChecks({ units, onSelectUnit }: {
  readonly units: readonly StudioLocalizationUnit[];
  readonly onSelectUnit: (unitId: string) => void;
}) {
  const bt = useBilingual("StudioLocalizationDialogueChecks");
  const { fit, budget, items } = useMemo(() => {
    const pages = [{
      id: PAGE_ID,
      elements: units.map((unit, index) => ({
        id: unit.id, type: "bubble" as const, text: unit.sourceText, variant: "speech",
        x: 24, y: 24 + index * 120,
        width: unit.balloonFit?.availableWidth ?? 280,
        height: unit.balloonFit?.availableHeight ?? 140,
        fontSize: unit.balloonFit?.actualFontSize ?? 14,
      })),
      dialogueI18n: Object.fromEntries(units
        .filter(unit => unit.translatedText.trim())
        .map(unit => [unit.id, { [unit.targetLocale]: unit.translatedText }])),
    }];
    return {
      fit: previewDialogueBubbleFit(pages),
      budget: previewDialogueLengthBudget(pages),
      items: units.map(unit => ({
        id: unit.id, pageId: PAGE_ID, pageIndex: 0, elType: "bubble" as const,
        variant: "speech", text: unit.sourceText, hidden: false, locked: false,
      })),
    };
  }, [units]);

  return (
    <>
      <p className="text-xs text-fg-2">
        {bt("말풍선 맞춤은 미리보기예요. 치수가 없는 문구는 기본 크기로 추정하므로 실제 원고에서 다시 확인하세요.", "Balloon fit is a preview. Lines without dimensions use estimated defaults; verify them on the artwork.")}
      </p>
      <StudioDialogueBubbleFitSection warnings={fit.warnings} summary={fit.summary} onSelectElement={(_, id) => onSelectUnit(id)} />
      <StudioDialogueLengthBudgetSection result={budget} onSelectElement={(_, id) => onSelectUnit(id)} />
      <StudioDialogueRegisterSection items={items} showPage={false} onSelectElement={(_, id) => onSelectUnit(id)} />
    </>
  );
}
