"use no memo";
// 같은 호스트에서 편집 대상과 로딩 상태가 바뀔 수 있다.
import { Eye } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageCast, type StageDialogueActor, type StageDialogueHost, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import type { StagePairGazeCommand, StagePairGazeRequest, StagePairGazeResult } from "./studio-stage-pair-gaze";
import type { StageDialoguePair } from "./useStageDialoguePair";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StageDialogueHost & Pick<StudioStageSpawnerHostLike, "getCustomModels" | "physicsRuntimeSourceRef" | "frozenCut">
    & { readonly commitStagePairGaze?: StagePairGazeCommand };
  readonly pair: StageDialoguePair;
  readonly disabled: boolean;
}

function requestFor(h: StageDialogueHost, actors: readonly StageDialogueActor[]): StagePairGazeRequest | null {
  const identify = createStageModelResolver(h);
  function participant(actor: StageDialogueActor | undefined) {
    const model = actor?.model;
    if (!model?.modelId || model.linkedSourceId) return null;
    const { contentHash } = identify(model);
    return contentHash && stageWebtoonActorForHash(contentHash)
      ? { id: model.id, modelId: model.modelId, contentHash } : null;
  }
  const a = participant(actors[0]), b = participant(actors[1]);
  return a && b ? { actors: [a, b] } : null;
}

const ready = (actor: StageDialogueActor) => !actor.locked && !actor.previewOnly
  && actor.status === "ready" && actor.model?.parentId == null;

export function StudioStagePairGaze({ h, pair, disabled }: Props) {
  const bt = useBilingual("StudioStagePairGaze");
  const hint = useId();
  const [notice, setNotice] = useState<{ models: readonly (StudioStageModel | undefined)[]; result: StagePairGazeResult }>();
  const actors = pair.cast.pair;
  if (!h.commitStagePairGaze || !pair.keys || !requestFor(h, actors)) return null;
  const blocked = disabled || h.frozenCut || !actors.every(ready);
  const liveModels = () => h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  // 명령 직후의 두 개체만 대조한다. 실행 취소나 손·얼굴 편집은 위치가 같아도 개체를 교체한다.
  function subjects() {
    const models = liveModels();
    return actors.map(actor => models?.find(model => model.id === actor.model?.id));
  }
  const result = notice && !blocked && subjects().every((model, i) => model === notice.models[i]) ? notice.result : undefined;
  function apply() {
    if (blocked || !pair.keys || !h.commitStagePairGaze) return;
    const current = resolveStageCast(h, pair.keys, liveModels());
    const request = requestFor(h, current.pair);
    const unchangedPair = current.pair.every((actor, index) =>
      ready(actor) && actor.key === actors[index]?.key && actor.model?.modelId === actors[index]?.model?.modelId);
    const outcome = request && unchangedPair ? h.commitStagePairGaze(request) : "blocked";
    if (outcome === "applied" || outcome === "unchanged") pair.remember();
    setNotice({ models: subjects(), result: outcome });
  }

  const message = result === "turn"
    ? bt("목을 너무 많이 돌려야 해요. 먼저 ‘제자리에서 마주 보기’로 몸을 돌려 주세요.",
      "The turn is too wide. Use “Face each other in place” first.")
    : result === "distance"
      ? bt("두 사람이 너무 가깝거나 높이 차가 커요. 거리를 조금 늘려 주세요.",
        "The actors are too close or too far apart in height. Move them a little farther apart.")
      : result === "pose"
        ? bt("두 사람의 포즈를 켜고 강도를 높여 주세요.", "Enable both poses and increase their strength.")
        : result === "blocked"
          ? bt("두 사람의 상태를 확인하고 다시 시도해 주세요.", "Check both characters and try again.")
          : result === "applied"
            ? bt("두 사람의 고개를 서로에게 돌렸어요.", "Both characters are looking at each other.")
            : result === "unchanged"
              ? bt("이미 서로를 바라보고 있어요.", "They’re already looking at each other.")
              : null;
  return <>
    <button type="button" disabled={blocked} onClick={apply} aria-describedby={hint} data-testid="stage-pair-gaze"
      className={"mt-1.5 flex min-h-11 min-w-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg hover:border-accent/55 hover:text-accent disabled:opacity-55 [word-break:keep-all] " + STUDIO_FOCUS_RING}>
      <Eye size={14} aria-hidden />
      {bt("두 사람 시선 맞추기", "Make eye contact")}
    </button>
    <p id={hint} role="status" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
      {message ?? bt("자세는 유지하고 고개만 상대 얼굴 쪽으로 돌려요.", "Turn both heads toward each other without changing the poses.")}
    </p>
  </>;
}
