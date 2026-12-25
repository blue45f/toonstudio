import type { StudioVirtualStageKind } from "../office2d/studio-virtual-space-stage-mode";
import type { StudioVirtualArtStyleKey } from "../studio-virtual-space-art-style";
import { memo } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioVirtualSpacePresenceState } from "../studio-virtual-space-model";
import { useStudioWebtoonWorkStatus } from "../studio-virtual-space-work-status";
import { SpaceAvatar } from "./SpaceAvatar";
import {
  spaceStatusOption,
  spaceStatusUrgencyOptionById,
  useSpaceStatusExtras,
  type SpaceStatusUrgency,
} from "./space-dock-model";

/** 참가자 탭 맨 위의 내 카드: 아바타·이름·상태·업무 상태·긴급도·현재 위치와 캐릭터 바꾸기 버튼. */
export const SpaceSelfCard = memo(function SpaceSelfCard({
  identity, name, self, artStyle, stageKind, zoneLabelKo, zoneLabelEn, onEditCharacter, roleLabelKo, roleLabelEn, statusUrgency,
}: {
  readonly identity: string;
  readonly name: string;
  readonly stageKind?: StudioVirtualStageKind;
  readonly artStyle?: StudioVirtualArtStyleKey;
  readonly self: Pick<StudioVirtualSpacePresenceState, "activity" | "avatarIndex" | "appearance" | "userStatus">;
  readonly zoneLabelKo: string;
  readonly zoneLabelEn: string;
  readonly onEditCharacter: () => void;
  /** 내 직군 표시명 (커스텀 라벨 우선). 직군이 없으면 배지를 그리지 않는다. */
  readonly roleLabelKo?: string | null;
  readonly roleLabelEn?: string | null;
  readonly statusUrgency?: SpaceStatusUrgency;
}) {
  const bt = useBilingual("SpaceSelfCard");
  const extras = useSpaceStatusExtras();
  const { option: workStatus } = useStudioWebtoonWorkStatus();
  const status = spaceStatusOption(self.activity, self.userStatus);
  const urgency = spaceStatusUrgencyOptionById(statusUrgency ?? extras.statusUrgency);
  return <section className="space-panel-section space-self-card [word-break:keep-all]" aria-label={bt("나", "Me")}>
    <SpaceAvatar stageKind={stageKind} artStyle={artStyle} identity={identity} activity={self.activity} avatarIndex={self.avatarIndex} appearance={self.appearance} self size="lg" />
    <div>
      <strong>{name} · {bt("나", "Me")}{roleLabelKo ? <span className="space-self-card__role">{bt(roleLabelKo, roleLabelEn ?? roleLabelKo)}</span> : null}</strong>
      <small><span className="space-status-dot" data-activity={self.activity} data-status={status.id} aria-hidden />{bt(status.labelKo, status.labelEn)}
        {workStatus ? <span data-testid="space-self-card-work-status">{` · ${workStatus.glyph} ${bt(workStatus.labelKo, workStatus.labelEn)}`}</span> : null}
        {urgency.id !== "normal" ? ` · ${urgency.badge} ${bt(urgency.labelKo, urgency.labelEn)}` : null}
        {zoneLabelKo ? ` · ${bt(zoneLabelKo, zoneLabelEn)}` : null}</small>
    </div>
    <button type="button" className="space-pill-button min-h-11" onClick={onEditCharacter}>{bt("캐릭터 바꾸기", "Change character")}</button>
  </section>;
});
