"use no memo";
import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { isStageArtworkGripId } from "./studio-stage-artwork-grip";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { isStagePoseTarget, readStageGripTarget } from "./studio-stage-grip-occupancy";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import { createStageModelResolver, supportsStageHandGrip } from "./studio-stage-model-identity";
import { createStageSelectionCheck } from "./studio-stage-selection";
import { gripStageHandProp } from "./studio-unified-scene-graph-controller";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Side = StageHandPropRequest["hand"];
type Receiver = NonNullable<StageHandPropRequest["passTo"]>;

interface Props {
  readonly h: StudioUnifiedStageHostLike;
  readonly actorId: string;
  readonly propId: string;
  readonly assetId: string;
  readonly side: Side;
  readonly disabled: boolean;
  readonly onPassed: (message: string, receiver: Receiver) => void;
}

/** 장면에서 확인한 소품과 빈손을 보여 준다. 실제 접촉과 손의 크기는 명령이 다시 확인한다. */
function readPass({ h, actorId, propId, assetId, side }: Props) {
  const { actor, models, poseReady } = readStageGripTarget(h, actorId);
  const prop = models.find(model => model.id === propId);
  if (!actor?.modelId || actor.parentId || actor.linkedSourceId || !isStagePoseTarget(h, actor)
    || !prop?.modelId || prop.parentId !== actorId || prop.handGrip?.side !== side || prop.linkedSourceId) return null;
  const resolve = createStageModelResolver(h);
  const sender = resolve(actor), item = resolve(prop);
  const senderHash = sender.contentHash;
  const artwork = item.kind === "prop" && !!item.contentHash && isStageArtworkGripId(item.propAssetId, item.contentHash);
  if (sender.kind !== "character" || !senderHash || !supportsStageHandGrip(senderHash) || item.propAssetId !== assetId
    || (!artwork && !STAGE_GRIP_CATALOG.some(entry => entry.id === assetId && entry.hash === item.contentHash))) return null;
  const check = createStageSelectionCheck([...models, ...(h.primitives ?? [])], h.effectivelyVisibleLayerIds);
  const disabled = !poseReady || sender.locked || item.locked || !!check(actorId) || !!check(propId);
  const occupied = new Map<string, Set<Side>>();
  const grouped = new Set<string>();
  for (const primitive of h.physicsRuntimeSourceRef?.current?.primitives ?? []) {
    if (primitive.parentId) grouped.add(primitive.parentId);
  }
  for (const model of models) {
    if (!model.parentId) continue;
    const hands = occupied.get(model.parentId) ?? new Set<Side>();
    if (!model.handGrip || model.linkedSourceId || hands.has(model.handGrip.side)) grouped.add(model.parentId);
    else hands.add(model.handGrip.side);
    occupied.set(model.parentId, hands);
  }
  const names = new Map<string, number>();
  const candidates = models.flatMap(model => {
    if (!model.modelId || model.id === actorId || model.id === propId || model.parentId || model.linkedSourceId
      || model.handGrip || check(model.id) === "hidden") return [];
    const { kind, contentHash, locked } = resolve(model);
    if (kind !== "character" || !contentHash || !supportsStageHandGrip(contentHash)) return [];
    const name = model.name?.trim() || "";
    names.set(name, (names.get(name) ?? 0) + 1);
    const hands = occupied.get(model.id);
    const blocked = locked || !!check(model.id) || grouped.has(model.id)
      || !!model.pose && (!model.pose.enabled || model.pose.weight !== 1);
    return [{
      name, hands, blocked, key: JSON.stringify([model.id, model.modelId, contentHash]),
      target: { actorId: model.id, actorModelId: model.modelId, contentHash, senderHash },
    }];
  });
  return { actorModelId: actor.modelId, propModelId: prop.modelId, senderHash, candidates, names,
    disabled: disabled || grouped.has(actorId) };
}

/** 간편·정밀 편집 모두 보내는 배역을 선택한 채 상대의 빈손을 한 번 누른다. */
export function StudioStageHandOff(props: Props) {
  const bt = useBilingual("StudioStageHandProp");
  const { h, actorId, propId, assetId, side, onPassed } = props;
  const state = readPass(props);
  const initial = state?.candidates.find(actor => !actor.blocked && actor.hands?.size !== 2) ?? state?.candidates[0];
  const [choice, choose] = useState(initial?.key);
  const [failed, setFailed] = useState(false);
  if (!state?.candidates.length) return null;
  const { candidates, names } = state;
  // 선택한 상대가 다른 원본으로 바뀌었다면 같은 순번의 다른 사람에게 자동으로 넘기지 않는다.
  const target = choice ? candidates.find(actor => actor.key === choice) : initial;
  const label = (candidate: typeof candidates[number]) => {
    const name = candidate.name || bt("배역", "Character");
    return (names.get(candidate.name) ?? 0) > 1 ? name + " (" + (candidates.indexOf(candidate) + 1) + ")" : name;
  };
  const name = target ? label(target) : "";
  const locked = props.disabled || state.disabled || !target || target.blocked;
  const pass = (hand: Side) => {
    if (!target || locked || target.hands?.has(hand)) return;
    const live = readPass(props);
    const current = live?.candidates.find(actor => actor.key === target.key);
    const receiver = { ...target.target, hand };
    if (!live || live.disabled || live.actorModelId !== state.actorModelId || live.propModelId !== state.propModelId
      || live.senderHash !== state.senderHash || !current || current.blocked || current.hands?.has(hand)
      || !gripStageHandProp(h, actorId, propId, assetId, side, false, receiver)) {
      setFailed(true);
      return;
    }
    setFailed(false);
    onPassed(formatI18nTemplate(hand === "left"
      ? bt("{name}의 왼손에 건넸어요.", "Passed to {name}’s left hand.")
      : bt("{name}의 오른손에 건넸어요.", "Passed to {name}’s right hand."), { name }), receiver);
  };
  const title = bt("소품 건네기", "Pass prop");
  return <div role="group" aria-label={title} data-testid="stage-pass-prop"
    className="mt-1 grid min-w-0 gap-1 border-t border-line pt-1.5 text-xs text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
    {candidates.length === 1 && target ? (
      <p className="font-semibold">{formatI18nTemplate(bt("{name}에게 건네기", "Pass to {name}"), { name })}</p>
    ) : (
      <label className="grid min-w-0 gap-1 font-semibold">{title}
        <select className={"min-h-11 w-full min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 text-fg " + STUDIO_FOCUS_RING}
          aria-label={bt("받는 배역", "Recipient")} disabled={props.disabled} value={target?.key ?? ""}
          onChange={event => { choose(event.target.value); setFailed(false); }}>
          {!target && <option value="" disabled>{bt("받는 배역을 다시 선택하세요", "Select a recipient again")}</option>}
          {candidates.map(actor => <option key={actor.key} value={actor.key}>{label(actor)}</option>)}
        </select>
      </label>
    )}
    {target && <div key={target.key} className="grid min-w-0 grid-cols-2 gap-1.5">
      {(["left", "right"] as const).map(hand => {
        const occupied = target.hands?.has(hand);
        const action = hand === "left"
          ? bt("{name}의 왼손에 건네기", "Pass to {name}’s left hand")
          : bt("{name}의 오른손에 건네기", "Pass to {name}’s right hand");
        return <button type="button" key={hand} aria-label={formatI18nTemplate(action, { name })}
          className={"min-h-11 min-w-11 touch-manipulation rounded-lg border border-line bg-panel px-1 py-1 font-semibold hover:border-accent disabled:opacity-60 " + STUDIO_FOCUS_RING}
          disabled={locked || occupied} onClick={() => pass(hand)}>
          {hand === "left" ? bt("왼손", "Left hand") : bt("오른손", "Right hand")}
          {occupied && <span className="block font-normal">{bt("사용 중", "Occupied")}</span>}
        </button>;
      })}
    </div>}
    {target && (failed ? <p role="alert" className="text-fg-2">{bt("건네지 못했어요. 두 인물의 자세와 손맞춤, 소품 크기를 확인하세요.",
      "Couldn’t pass the prop. Check both poses, hand contact and prop size.")}</p>
      : target.blocked ? <p className="text-fg-2">{bt("받는 배역의 잠금과 포즈를 확인하세요.", "Check the recipient’s lock and pose.")}</p>
      : target.hands?.size === 2 && <p className="text-fg-2">{bt("받는 배역의 한 손을 먼저 비워 주세요.", "Free one of the recipient’s hands first.")}</p>)}
  </div>;
}
