"use no memo";
// 같은 호스트에서 편집 대상과 로딩 상태가 바뀔 수 있다.
import { Eye, MessageCircle } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { isStageDialogueActorHash } from "./studio-stage-dialogue-acting";
import { resolveStageCast, type StageDialogueActor, type StageDialogueHost, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { createStageModelResolver, stageWebtoonActorForHash, stageWorkshopActorForHash } from "./studio-stage-model-identity";
import type { StagePairGazeCommand, StagePairGazeRequest, StagePairGazeResult } from "./studio-stage-pair-gaze";
import type { StageDialoguePair } from "./useStageDialoguePair";

import { withJosa } from "@/shared/lib/hangul";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StageDialogueHost & Pick<StudioStageSpawnerHostLike, "getCustomModels" | "physicsRuntimeSourceRef" | "frozenCut">
    & { readonly commitStagePairGaze?: StagePairGazeCommand };
  readonly pair: StageDialoguePair;
  readonly disabled: boolean;
}

function supportsGaze(hash: string) {
  return isStageDialogueActorHash(hash) || !!stageWebtoonActorForHash(hash) || !!stageWorkshopActorForHash(hash);
}

function requestFor(h: StageDialogueHost, actors: readonly StageDialogueActor[], reverse = false): StagePairGazeRequest | null {
  const identify = createStageModelResolver(h);
  function participant(actor: StageDialogueActor | undefined) {
    const model = actor?.model;
    if (!model?.modelId || model.linkedSourceId) return null;
    const { contentHash } = identify(model);
    return contentHash ? { id: model.id, modelId: model.modelId, contentHash } : null;
  }
  const a = participant(actors[0]), b = participant(actors[1]);
  const guest = a ?? b;
  const linked = actors.find(actor => actor.linked)?.linked;
  if (actors.length === 2 && guest && linked?.sourceHash && linked.placementHash
    && supportsGaze(guest.contentHash)) {
    return { mode: "linked", actors: [guest], target: {
      elementId: linked.elementId, sourceHash: linked.sourceHash, placementHash: linked.placementHash,
    } };
  }
  if (!a || !b) return null;
  if (isStageDialogueActorHash(a.contentHash) && isStageDialogueActorHash(b.contentHash)) {
    return { actors: reverse ? [b, a] : [a, b], mode: "dialogue" };
  }
  if (stageWebtoonActorForHash(a.contentHash) && stageWebtoonActorForHash(b.contentHash)) return { actors: [a, b] };
  return [a, b].every(actor => supportsGaze(actor.contentHash))
    ? { mode: "gaze", actors: [a, b] } : null;
}

const actionClass = "flex min-h-11 min-w-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg hover:border-accent/55 hover:text-accent disabled:opacity-55 [word-break:keep-all] " + STUDIO_FOCUS_RING;

const ready = (actor: StageDialogueActor) => !actor.locked && !actor.previewOnly
  && actor.status === "ready" && actor.model?.parentId == null;

export function StudioStagePairGaze({ h, pair, disabled }: Props) {
  const bt = useBilingual("StudioStagePairGaze");
  const hint = useId();
  const gazeHint = useId();
  const [notice, setNotice] = useState<{ models: readonly (StudioStageModel | string | undefined)[]; result: StagePairGazeResult; speech: boolean }>();
  const actors = pair.cast.pair;
  const shown = requestFor(h, actors);
  if (!h.commitStagePairGaze || !pair.keys || !shown) return null;
  const canSpeak = shown.mode === "dialogue";
  const linked = actors.find(actor => actor.linked)?.linked;
  const names = actors.map(actor => actor.label.split(" (")[0].trim() || actor.label);
  const speaker = (index: number) => {
    const name = names[index];
    return names[0] === names[1] ? (index + 1) + " · " + name : name;
  };
  const blocked = disabled || h.frozenCut || !actors.every(ready) || (shown.mode === "linked" && (
    !linked || !h.readyCloneIds?.has(shown.actors[0].id) || h.sharedCharacterStatuses?.[linked.runtimeKey] !== "ready"
    || !h.sharedCharacterCaptureElementIds?.includes(linked.elementId)
  ));
  const liveModels = () => h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  // 명령 직후의 두 개체만 대조한다. 실행 취소나 손·얼굴 편집은 위치가 같아도 개체를 교체한다.
  function subjects() {
    const models = liveModels();
    return actors.map(actor => actor.linked
      ? JSON.stringify([actor.linked.elementId, actor.linked.sourceHash, actor.linked.placementHash])
      : models?.find(model => model.id === actor.model?.id));
  }
  const result = notice && !blocked && subjects().every((model, i) => model === notice.models[i]) ? notice.result : undefined;
  const dialogue = canSpeak && (!result || notice?.speech);
  function apply(speakerIndex?: number) {
    const reverse = speakerIndex === 1;
    if (blocked || !pair.keys || !h.commitStagePairGaze) return;
    const current = resolveStageCast(h, pair.keys, liveModels());
    const request = requestFor(h, current.pair, reverse);
    const unchangedPair = current.pair.every((actor, index) =>
      ready(actor) && actor.key === actors[index]?.key && actor.model?.modelId === actors[index]?.model?.modelId);
    const sameTarget = request?.mode !== "linked" || (shown?.mode === "linked"
      && request.target.elementId === shown.target.elementId && request.target.sourceHash === shown.target.sourceHash
      && request.target.placementHash === shown.target.placementHash);
    const sameCast = request && sameTarget && request.mode === shown?.mode && request.actors.every((actor, i) => {
      const prior = shown?.actors[reverse ? 1 - i : i];
      return actor.id === prior?.id && actor.contentHash === prior.contentHash;
    });
    const command = request?.mode === "dialogue" && speakerIndex === undefined ? { ...request, mode: "gaze" as const } : request;
    const outcome = sameCast && unchangedPair && command ? h.commitStagePairGaze(command) : "blocked";
    if (outcome === "applied" || outcome === "unchanged") pair.remember();
    setNotice({ models: subjects(), result: outcome, speech: speakerIndex !== undefined });
  }

  function feedback() {
    if (linked) {
      if (actors.some(actor => actor.status !== "ready")) return bt("두 인물이 모두 준비되면 시선을 맞출 수 있어요.", "Wait until both characters are ready.");
      if (actors.some(actor => actor.locked)) return bt("잠긴 인물을 먼저 풀어 주세요.", "Unlock the characters first.");
      if (actors.some(actor => actor.previewOnly)) return bt("원고 인물을 촬영에 포함해 주세요.", "Include the linked character in the shot.");
      switch (result) {
        case "turn": return bt("고개만 돌리기엔 각도가 커요. 몸을 상대 쪽으로 돌려 주세요.", "Turn the guest’s body closer to the other character first.");
        case "distance": return bt("두 인물을 조금 더 떨어뜨려 주세요.", "Move the characters a little farther apart.");
        case "pose": return bt("고개를 돌릴 인물의 포즈를 켜고 강도를 높여 주세요.", "Enable the guest’s pose and increase its strength.");
        case "blocked": return bt("인물과 원고 연결 상태를 확인해 주세요.", "Check the character and its link to the page.");
        case "applied": return bt("원고 인물을 향해 고개만 돌렸어요.", "Turned only the guest’s head toward the linked character.");
        case "unchanged": return bt("이미 원고 인물을 바라보고 있어요.", "Already looking at the linked character.");
        default: return bt("원고 인물과 손짓은 그대로 두고 고개만 돌려요.", "Turn only the guest’s head. The linked character and gestures stay as they are.");
      }
    }
    switch (result) {
      case "turn":
        return bt("먼저 ‘제자리에서 마주 보기’로 두 사람을 돌려 주세요.", "Use “Face each other in place” first.");
      case "distance":
        return bt("손이 닿거나 키 차이가 커요. 두 사람을 조금 더 띄워 주세요.",
          "The hands may touch or the height difference is too large. Move the actors farther apart.");
      case "pose":
        return dialogue
          ? bt("직접 잡은 자세를 유지했어요. 두 사람을 기본 서기, 강도 100%로 맞춰 주세요.",
            "Your pose is preserved. Set both characters to relaxed standing at 100% strength.")
          : bt("두 사람의 포즈를 켜고 강도를 높여 주세요.", "Enable both poses and increase their strength.");
      case "blocked":
        return bt("두 사람의 상태를 확인하고 다시 시도해 주세요.", "Check both characters and try again.");
      case "applied":
        return dialogue ? bt("두 사람의 손짓과 시선을 맞췄어요.", "Updated gestures and gaze for both characters.")
          : bt("두 사람의 고개를 서로에게 돌렸어요.", "Both characters are looking at each other.");
      case "unchanged":
        return dialogue ? bt("이미 같은 대화 자세예요.", "These roles are already set.")
          : bt("이미 서로를 바라보고 있어요.", "They’re already looking at each other.");
      default:
        return dialogue ? bt("말할 사람을 고르면 상대는 듣는 자세를 취해요.", "Choose who speaks. The other character listens.")
          : bt("자세는 유지하고 고개만 상대 얼굴 쪽으로 돌려요.", "Turn both heads toward each other without changing the poses.");
    }
  }
  function gazeLabel() {
    if (!linked) return bt("두 사람 시선 맞추기", "Make eye contact");
    const index = actors.findIndex(actor => actor.model);
    const guest = speaker(index), lead = speaker(1 - index);
    return bt("{subject} {lead} 보기", "Have {guest} look at {lead}")
      .replace(/\{subject\}|\{guest\}|\{lead\}/gu, key => key === "{lead}" ? lead : key === "{guest}" ? guest : withJosa(guest, "이/가"));
  }
  return <>
    {canSpeak && (
      <div role="group" aria-label={bt("대화 연기", "Dialogue acting")} className="mt-1.5 grid grid-cols-2 gap-1.5">
        {actors.map((actor, index) => (
          <button type="button" key={actor.key} className={actionClass}
            disabled={blocked} onClick={() => apply(index)} aria-describedby={dialogue ? hint : gazeHint}>
            <MessageCircle size={14} aria-hidden className="shrink-0" />
            <span className="[overflow-wrap:anywhere]">{bt(speaker(index) + " 말하기", speaker(index) + " speaks")}</span>
          </button>
        ))}
      </div>
    )}
    <button type="button" disabled={blocked} onClick={() => apply()} aria-describedby={dialogue ? gazeHint : hint}
      data-testid={linked ? "stage-guest-gaze" : "stage-pair-gaze"} className={"mt-1.5 " + actionClass}>
      <Eye size={14} aria-hidden className="shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{gazeLabel()}</span>
    </button>
    {canSpeak && <span className="sr-only" id={gazeHint}>
      {dialogue ? bt("자세는 유지하고 고개만 상대 얼굴 쪽으로 돌려요.", "Turn both heads toward each other without changing the poses.")
        : bt("말할 사람을 고르면 상대는 듣는 자세를 취해요.", "Choose who speaks. The other character listens.")}
    </span>}
    <p id={hint} role="status" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
      {feedback()}
    </p>
  </>;
}
