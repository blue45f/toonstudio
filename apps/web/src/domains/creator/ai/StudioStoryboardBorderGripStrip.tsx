/**
 * 마스터 카드 'AI 스토리보드 연출 코칭' 안의 컷 테두리·여백 / 손에 쥐는 물건 제안.
 *
 * AI가 대본을 읽고 답했을 때만 보인다. 컷 번호는 AI가 답한 대본 번호를 그대로 쓰고, 그림은 보지 않았으므로 점수는 두지
 * 않는다. 문구는 ai/studio-production-assist-i18n 사전 키다.
 */
import type { ReactElement } from "react";

import type {
  AssistHandPropGripLockView,
  AssistPanelBorderGutterLockView,
} from "./assist/ai-webtoon-storyboard-assist";

import { useT } from "@/shared/lib/i18n";

import "./studio-production-assist-i18n";

const FRAME_COPY: Readonly<Record<AssistPanelBorderGutterLockView["panelBorderSpecs"][number]["frameStyle"], readonly [string, string]>> = {
  "rectangular-standard": ["studio.productionAssist.border.frame.rectangle", "네모난 컷"],
  "diagonal-slash-cut": ["studio.productionAssist.border.frame.diagonal", "비스듬한 컷"],
  "frameless-full-bleed": ["studio.productionAssist.border.frame.fullBleed", "테두리 없이 화면 가득"],
  "overlapping-inset": ["studio.productionAssist.border.frame.inset", "겹쳐 넣은 작은 컷"],
  "shattered-impact-frame": ["studio.productionAssist.border.frame.shattered", "깨진 테두리"],
};

const HAND_COPY: Readonly<Record<AssistHandPropGripLockView["cutGripDirectives"][number]["activeHand"], readonly [string, string]>> = {
  "right-hand": ["studio.productionAssist.grip.hand.right", "오른손"],
  "left-hand": ["studio.productionAssist.grip.hand.left", "왼손"],
  "two-handed": ["studio.productionAssist.grip.hand.both", "두 손"],
};

export interface StudioStoryboardBorderGripStripProps {
  readonly borderGutterLock: AssistPanelBorderGutterLockView | null;
  readonly handPropGripLock: AssistHandPropGripLockView | null;
}

export function StudioStoryboardBorderGripStrip({
  borderGutterLock,
  handPropGripLock,
}: StudioStoryboardBorderGripStripProps): ReactElement | null {
  const t = useT();
  if (!borderGutterLock && !handPropGripLock) return null;
  const cutLabel = (cutNumber: number): string => t("studio.productionAssist.cutLabel", { cut: cutNumber }, "컷 {cut}");
  return (
    <div
      data-testid="storyboard-border-grip-consistency-strip"
      className="grid grid-cols-1 gap-1 border-t border-line pt-1.5 text-xs sm:grid-cols-2"
    >
      {borderGutterLock ? (
        <div className="min-w-0 rounded bg-raised px-2 py-1 text-fg-2">
          <strong className="text-accent">{t("studio.productionAssist.border.title", "컷 테두리와 여백")}</strong>
          <ul className="flex list-none flex-col gap-0.5 p-0">
            {borderGutterLock.panelBorderSpecs.map((spec) => (
              <li key={spec.cutNumber}>
                {[
                  cutLabel(spec.cutNumber),
                  t(...FRAME_COPY[spec.frameStyle]),
                  t("studio.productionAssist.border.tilt", { degrees: spec.diagonalTiltDeg }, "기울기 {degrees}°"),
                  t("studio.productionAssist.border.thickness", { px: spec.borderThicknessPx }, "테두리 {px}px"),
                  t("studio.productionAssist.border.gutter", { px: spec.gutterHeightPx }, "아래 여백 {px}px"),
                  `${spec.gutterGradientFromHex} → ${spec.gutterGradientToHex}`,
                  ...(spec.popOutBreakthroughElementKo
                    ? [`${t("studio.productionAssist.border.popOut", "컷 밖으로")} ${spec.popOutBreakthroughElementKo}`]
                    : []),
                ].join(" · ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {handPropGripLock ? (
        <div className="min-w-0 rounded bg-raised px-2 py-1 text-fg-2">
          <strong className="text-accent">{t("studio.productionAssist.grip.title", "손에 쥐는 물건")}</strong>
          {handPropGripLock.propNameKo ? (
            <>
              <p>{[handPropGripLock.characterName, handPropGripLock.propNameKo].filter(Boolean).join(" · ")}</p>
              <ul className="flex list-none flex-col gap-0.5 p-0">
                {handPropGripLock.cutGripDirectives.map((directive) => (
                  <li key={directive.cutNumber}>
                    {[cutLabel(directive.cutNumber), t(...HAND_COPY[directive.activeHand]), directive.thumbAndIndexArticulationKo].join(" · ")}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>{t("studio.productionAssist.grip.none", "대본에 손에 쥐는 물건이 나오지 않아요.")}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
