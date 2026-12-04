import { StudioToggleChip } from "../studio-panel-ui";
import {
  STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS,
  type StudioMannequinHandTargetId,
} from "./studio-mannequin-multi-hand";

interface StudioMagicPoserPartnerHandSelectorProps {
  readonly partnerHandTargets: ReadonlySet<StudioMannequinHandTargetId>;
  readonly onToggleTarget: (target: StudioMannequinHandTargetId) => void;
}

/** 다중 인형 장면에 상대 손이 있을 때 동시 손 프리셋·컬 적용 대상을 선택한다. */
export function StudioMagicPoserPartnerHandSelector({
  partnerHandTargets,
  onToggleTarget,
}: StudioMagicPoserPartnerHandSelectorProps) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="상대 손 동시 적용">
      <span className="text-[0.68rem] font-bold text-fg-2">상대 손에도 함께 적용</span>
      <StudioToggleChip
        active={partnerHandTargets.has("partner-left")}
        onClick={() => onToggleTarget("partner-left")}
      >
        {STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS["partner-left"]}
      </StudioToggleChip>
      <StudioToggleChip
        active={partnerHandTargets.has("partner-right")}
        onClick={() => onToggleTarget("partner-right")}
      >
        {STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS["partner-right"]}
      </StudioToggleChip>
    </div>
  );
}
