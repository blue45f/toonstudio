/**
 * 마스터 카드 'AI 스토리보드 연출 코칭' 안의 컷 테두리·여백 / 손가락 관절·파지법 띠.
 *
 * 모델을 부르지 않은 기본 템플릿은 고정 점수(예전 95점·97점)나 '고정' 같은 보장 없이 점검 목록으로 보이고, 점수는
 * AI 감수 결과일 때만 'AI 점수'로 밝혀 보인다. 문구는 ai/studio-production-assist-i18n 사전 키다.
 */
import type { ReactElement } from "react";

import type {
  AssistHandPropGripLockView,
  AssistPanelBorderGutterLockView,
} from "./assist/ai-webtoon-storyboard-assist";

import { useT } from "@/shared/lib/i18n";

import "./studio-production-assist-i18n";

export interface StudioStoryboardBorderGripStripProps {
  readonly borderGutterLock: AssistPanelBorderGutterLockView;
  readonly handPropGripLock: AssistHandPropGripLockView;
}

export function StudioStoryboardBorderGripStrip({
  borderGutterLock,
  handPropGripLock,
}: StudioStoryboardBorderGripStripProps): ReactElement {
  const t = useT();
  const peakCut = borderGutterLock.panelBorderSpecs[1];
  const borderScore = borderGutterLock.source === "claude-live" ? borderGutterLock.overallTensionCurveScore : null;
  const gripScore = handPropGripLock.source === "claude-live" ? handPropGripLock.anatomyConsistencyScore : null;
  return (
    <div
      data-testid="storyboard-border-grip-consistency-strip"
      className="grid grid-cols-1 gap-1 border-t border-line pt-1.5 text-xs sm:grid-cols-2"
    >
      <div className="rounded bg-raised px-2 py-1 text-fg-2">
        <strong data-testid="storyboard-border-heading" className="text-accent">
          {borderScore === null
            ? t("studio.productionAssist.border.checklistTitle", "컷 테두리·여백 점검 목록 (기본 템플릿 · 점수 없음)")
            : t("studio.productionAssist.border.liveScore", { score: borderScore }, "컷 테두리·여백 연속성 (AI 점수 {score}점)")}
          :
        </strong>{" "}
        컷#2 {peakCut?.frameStyle} ({peakCut?.diagonalTiltDeg}°) · 여백 {peakCut?.gutterHeightPx}px (
        {peakCut?.gutterGradientFromHex}→{peakCut?.gutterGradientToHex})
      </div>
      <div className="rounded bg-raised px-2 py-1 text-fg-2">
        <strong data-testid="storyboard-grip-heading" className="text-accent">
          {gripScore === null
            ? t("studio.productionAssist.grip.checklistTitle", "손가락 관절·파지법 점검 목록 (기본 템플릿 · 점수 없음)")
            : t("studio.productionAssist.grip.liveScore", { score: gripScore }, "손가락 관절·파지법 연속성 (AI 점수 {score}점)")}
          :
        </strong>{" "}
        {handPropGripLock.characterName} ({handPropGripLock.dominantHand}) · {handPropGripLock.propNameKo} (
        {handPropGripLock.cutGripDirectives[0]?.gripArchetype})
      </div>
    </div>
  );
}
