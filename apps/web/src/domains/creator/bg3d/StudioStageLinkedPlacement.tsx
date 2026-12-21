"use no memo";
// 도우미 호스트는 같은 객체에서 선택과 편집 잠금을 바꾼다.
import { StudioStageNudgeControls } from "./StudioStageNudgeControls";
import { useStageLinkedMovement, type LinkedMovementHost } from "./useStageLinkedMovement";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Actor = NonNullable<StudioBg3dSceneAssistantHost["effectiveSelectedSharedCharacter"]>;
interface Props {
  readonly h: LinkedMovementHost;
  readonly actor: Actor;
  readonly busy: boolean;
}

/** 원고의 인물이나 뼈를 수정하지 않고 이 배경에서의 접지점과 방향만 바꾼다. */
export function StudioStageLinkedPlacement({ h, actor, busy }: Props) {
  const bt = useBilingual("StudioStageLinkedPlacement");
  const { disabled, nudge, message } = useStageLinkedMovement(h, actor, busy);
  return (
    <section data-testid="linked-cast-position" aria-label={bt("원고 인물 위치와 방향", "Linked character placement")}>
      <StudioStageNudgeControls placement={actor.stageTransform} disabled={disabled} onNudge={nudge} />
      {message && <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all] [overflow-wrap:anywhere]" role="status">{message}</p>}
    </section>
  );
}
