"use no memo";
// 도우미 호스트는 같은 객체에서 선택과 편집 잠금을 바꾼다.
import { StudioStageActorSteps } from "./StudioStageNudgeControls";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Actor = NonNullable<StudioBg3dSceneAssistantHost["effectiveSelectedSharedCharacter"]>;
interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly actor: Actor;
  readonly busy: boolean;
  readonly selectedName?: string;
}

/** 원고의 인물이나 뼈를 수정하지 않고 이 배경에서의 접지점과 방향만 바꾼다. */
export function StudioStageLinkedPlacement({ h, actor, busy, selectedName }: Props) {
  const bt = useBilingual("StudioStageLinkedPlacement");
  return (
    <section data-testid="linked-cast-position" aria-label={bt("원고 인물 위치와 방향", "Linked character placement")}>
      <h4 data-stage-transform-target className="mb-2 text-sm font-semibold text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
        {bt("{name} 조정", "Adjust {name}").replace("{name}", () => selectedName || actor.label)}
      </h4>
      <StudioStageActorSteps key={actor.runtimeKey} h={h} placement={actor.stageTransform} busy={busy} />
    </section>
  );
}
