"use no memo";
// 손을 고르는 동안에도 호스트의 현재 배역과 카메라를 확인한다.
import { useId, useState } from "react";
import { Hand } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { planStageDialogueLayout } from "./studio-stage-dialogue-layout";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageCast, type StageDialogueActor, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import type { StagePalmSide } from "./studio-stage-paired-palm";
import type { StageDialoguePair } from "./useStageDialoguePair";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StageDialogueHost & Pick<StudioBg3dSceneAssistantHost, "sceneBaseDocument" | "viewportApiRef" | "commitStageHighFive">
    & Pick<StudioStageSpawnerHostLike, "getCustomModels" | "physicsRuntimeSourceRef">;
  readonly pair: StageDialoguePair | undefined;
  readonly disabled: boolean;
}

type Choice = StagePalmSide | "auto";

function ready(actor: StageDialogueActor) {
  return actor.status === "ready" && !actor.locked && !actor.previewOnly && actor.model?.parentId == null
    && !actor.model?.linkedSourceId;
}

export function StudioStageHighFive({ h, pair, disabled }: Props) {
  const bt = useBilingual("StudioStageHighFive");
  const hint = useId();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [result, setResult] = useState<"done" | "failed" | "changed" | null>(null);
  const [a, b] = pair?.cast.pair ?? [];
  if (!h.commitStageHighFive || !pair?.keys || !a?.model?.modelId || !b?.model?.modelId) return null;
  const pending = [a, b].find(actor => !ready(actor));
  const holding = (h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [])
    .some(model => model.handGrip && model.parentId && (model.parentId === a.model?.id || model.parentId === b.model?.id));
  const blocked = disabled || Boolean(pending) || holding;
  const reason = holding
    ? bt("두 팔의 자세가 바뀌어요. 먼저 손에서 소품을 분리해 주세요.", "Both arms will move. Detach held items first.")
    : !pending ? null : pending.status === "loading"
    ? bt("인물을 불러오는 중이에요.", "Loading characters…")
    : pending.locked && pending.status === "ready"
      ? bt("먼저 두 인물의 잠금을 풀어 주세요.", "Unlock both characters first.")
      : bt("따로 움직일 수 있는 인물 두 명을 골라 주세요.", "Choose two characters you can move independently.");
  const label = { auto: bt("자동", "Auto"), left: bt("왼손", "Left"), right: bt("오른손", "Right") };

  function apply() {
    if (blocked || !pair?.keys) return;
    const live = resolveStageCast(h, pair.keys, h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels);
    const [first, second] = live.pair;
    const camera = h.viewportApiRef?.current?.readFramingState?.()?.view ?? h.sceneBaseDocument?.camera;
    const view = camera?.position && camera.target ? { position: camera.position, target: camera.target } : undefined;
    if (!first?.model?.modelId || !second?.model?.modelId || !ready(first) || !ready(second)) {
      setResult("changed");
      return;
    }
    if ((h.viewportApiRef || camera) && !view) { setResult("failed"); return; }
    const layout = planStageDialogueLayout(live, {
      metres: 1.1, turn: 90, view: view ?? { position: [0, 1, 1], target: [0, 1, 0] },
    });
    const [p, q] = layout ?? [];
    if (!p || !q) { setResult("failed"); return; }
    // 두 사람이 마주 볼 때 카메라 쪽에 있는 손을 기본값으로 쓴다.
    const firstOnLeft = (p.x - q.x) * ((view?.position[2] ?? 1) - (view?.target[2] ?? 0))
      - (p.z - q.z) * ((view?.position[0] ?? 0) - (view?.target[0] ?? 0)) <= 0;
    function hand(actor: StageDialogueActor, onLeft: boolean): StagePalmSide {
      const choice = choices[actor.key];
      return choice && choice !== "auto" ? choice : onLeft ? "right" : "left";
    }
    const done = h.commitStageHighFive?.({
      actors: [
        { id: first.model.id, modelId: first.model.modelId, hand: hand(first, firstOnLeft) },
        { id: second.model.id, modelId: second.model.modelId, hand: hand(second, !firstOnLeft) },
      ],
      center: [(p.x + q.x) / 2, (p.z + q.z) / 2],
      yaw: p.rotationY,
    });
    setResult(done ? "done" : "failed");
    if (done) pair.remember();
  }

  return <div data-stage-high-five="" className="mt-1.5 rounded-xl border border-line bg-card p-1.5 text-xs text-fg [word-break:keep-all]">
    <details>
      <summary className={"min-h-11 min-w-11 cursor-pointer rounded-lg px-1.5 py-3 font-semibold text-fg-2 " + STUDIO_FOCUS_RING}>
        {bt("인물별 손 선택", "Choose hands")}
      </summary>
      <p className="px-1.5 pb-1.5 text-fg-2">
        {bt("‘자동’을 고르면 카메라에 가까운 손을 들어요. 손을 고른 뒤 ‘하이파이브’를 눌러 주세요.",
          "Auto picks the hand closest to the camera. Press “High five” to apply.")}
      </p>
      {[a, b].map((actor, i) => <fieldset key={actor.key} disabled={blocked} className="min-w-0 px-1 pb-1.5">
        <legend className="max-w-full truncate py-1 font-semibold" title={actor.label}>
          {a.label === b.label ? actor.label + " · " + (i + 1) : actor.label}
        </legend>
        <div className="grid grid-cols-3 gap-1">
          {(["auto", "left", "right"] as const).map(option => <button key={option} type="button"
            aria-pressed={(choices[actor.key] ?? "auto") === option}
            onClick={() => { setChoices(current => ({ ...current, [actor.key]: option })); setResult(null); }}
            className={"min-h-11 min-w-11 rounded-lg border border-line px-1 text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-fg disabled:opacity-55 " + STUDIO_FOCUS_RING}>
            {label[option]}
          </button>)}
        </div>
      </fieldset>)}
    </details>
    <button type="button" disabled={blocked} onClick={apply} aria-describedby={hint}
      className={"flex min-h-11 w-full min-w-11 items-center justify-center gap-1.5 rounded-lg bg-accent-soft px-2 py-1 font-semibold hover:bg-raised disabled:opacity-55 " + STUDIO_FOCUS_RING}>
      <Hand size={15} aria-hidden />
      {bt("하이파이브", "High five")}
    </button>
    <p id={hint} className={reason ? "px-1.5 pt-1.5 text-fg-2" : "sr-only"}>
      {reason ?? bt("두 사람을 마주 세우고 손바닥을 맞대도록 포즈를 바꿔요.", "Stand both characters face to face with their palms touching.")}
    </p>
    {result === "changed" && !blocked && <p className="px-1.5 pt-1.5 text-fg-2" role="alert">
      {bt("장면이 바뀌었어요. 두 인물을 다시 골라 주세요.", "The scene changed. Select the pair again.")}
    </p>}
    {result === "failed" && !blocked && <p className="px-1.5 pt-1.5 text-fg-2" role="alert">
      {bt("손바닥이 닿지 않아요. 손가락을 움직일 수 있는 두 인물을 고르고 높이 차이를 줄여 보세요.",
        "The hands can’t meet. Check that both characters have movable fingers and are standing at similar heights.")}
    </p>}
    <span role="status" className="sr-only">
      {result === "done" && bt("두 인물이 손바닥을 맞댔어요.", "The characters’ palms are touching.")}
    </span>
  </div>;
}
