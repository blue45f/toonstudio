"use no memo";
// 손을 고르는 동안에도 호스트의 현재 배역과 카메라를 확인한다.
import { useId, useState } from "react";
import { Hand } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { planStageDialogueLayout } from "./studio-stage-dialogue-layout";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageCast, type StageDialogueActor, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import { stageHighFiveMotions, type StageHighFiveMotion } from "./studio-stage-high-five-motion";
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

function HeightSketch({ motion }: { motion: StageHighFiveMotion }) {
  const kneel = motion === "kneel";
  return <svg width="40" height="30" viewBox="0 0 40 30" fill="none" stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2 27h36" strokeWidth="1.1" opacity=".4" />
    <g transform={kneel ? "translate(0 6)" : undefined}>
      <circle cx="12" cy="5" r="3.1" fill="currentColor" stroke="none" />
      <path d="M11 10l-1 6M11 10l5 3 5-5" />
    </g>
    <path d={kneel ? "M10 21l6-1 1 6h2M10 21l-1 5H4" : "M10 16l-2 10h2M10 16l5 10h2"} />
    <g transform={kneel ? undefined : "translate(0 -6)"}>
      <circle cx="29.5" cy="13" r="3.7" fill="currentColor" stroke="none" />
      <path d="M30 18l-1 3M30 18l-6-1-3-3" />
      <path d={kneel ? "M29 21l-2 5h-2M29 21l3 5h2" : "M29 21l-5 1 2 4M29 21l3 4 4-1"} />
    </g>
    <path d={kneel ? "M21 9V7m-4 4-1-1m9 1 1-1" : "M21 3V1m-4 4-1-1m9 1 1-1M28 24l-1 1m5-2v2"} strokeWidth="1.4" />
  </svg>;
}

export function StudioStageHighFive({ h, pair, disabled }: Props) {
  const bt = useBilingual("StudioStageHighFive");
  const hint = useId();
  const [picked, setPicked] = useState<{ key: string; motion: StageHighFiveMotion }>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [result, setResult] = useState<"done" | "failed" | "changed" | null>(null);
  const [a, b] = pair?.cast.pair ?? [];
  if (!h.commitStageHighFive || !pair?.keys || !a?.model?.modelId || !b?.model?.modelId) return null;
  const options = stageHighFiveMotions(a, b);
  const pairKey = JSON.stringify([a.key, b.key]);
  const jumping = a.model.pose?.soleLift || b.model.pose?.soleLift;
  const motion = !options ? undefined : picked?.key === pairKey && options[picked.motion] ? picked.motion
    : options.jump && (jumping || !options.kneel) ? "jump" : "kneel";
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
      ...(motion && { motion }),
    });
    setResult(done ? "done" : "failed");
    if (done) { setPicked(undefined); pair.remember(); }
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
    {options && <fieldset disabled={blocked} className="min-w-0 px-1 pb-2">
      <legend className="py-1 font-semibold">{bt("키 차이 맞추기", "Match heights")}</legend>
      {options.kneel && options.jump && <div className="grid grid-cols-2 gap-1.5">
        {(["kneel", "jump"] as const).map(kind => <button key={kind} type="button" aria-pressed={motion === kind}
          onClick={() => { setPicked({ key: pairKey, motion: kind }); setResult(null); }}
          className={"flex min-h-11 min-w-11 flex-col items-center gap-1 rounded-lg border border-line px-1 py-2 text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-fg disabled:opacity-55 " + STUDIO_FOCUS_RING}>
          <HeightSketch motion={kind} />
          {kind === "kneel" ? bt("무릎 낮추기", "Kneel") : bt("점프", "Jump")}
        </button>)}
      </div>}
      <p className="pt-1 text-fg-2" aria-live="polite">
        {motion === "kneel"
          ? bt("큰 인물이 한쪽 무릎을 내려 눈높이를 맞춰요.", "The taller character kneels to meet their partner’s gaze.")
          : bt("작은 인물이 뛰어올라 손을 맞대요.", "The shorter character jumps to reach the other hand.")}
      </p>
    </fieldset>}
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
