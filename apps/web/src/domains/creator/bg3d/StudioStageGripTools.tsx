"use no memo";
// 파일을 읽는 중에는 선택된 인물과 양손이 계속 바뀔 수 있다.
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Hand, Unlink2 } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioStageAddCard } from "./StudioStageAddCard";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { createStageModelResolver, supportsStageHandGrip } from "./studio-stage-model-identity";
import { useStageToolAnchor } from "./useStageToolAnchor";
import type { StageHandSelection } from "./useStageHandSelection";
import { stageSelectionIssue } from "./studio-stage-selection";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { readStageGripTarget } from "./studio-stage-grip-occupancy";
import { stageGripShape } from "./studio-stage-grip-shapes";
import { gripStageHandProp } from "./studio-unified-scene-graph-controller";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Side = "left" | "right";
type Host = Pick<StudioUnifiedStageHostLike,
  "importMarketplaceModelFiles" | "commitStageHandProp" | "open" | "readyCloneIds" | "failedCloneIds" |
  "customModels" | "getCustomModels" | "physicsRuntimeSourceRef" | "selectedIds" | "selectedIdsRef" |
  "modelLibrary" | "attachmentByStorageModelIdRef" | "genericModelClassifications" | "getSelectedCustomModel" |
  "isTransforming" | "isCapturing" | "isRestoringScene" | "isBatchRenderingShots" | "captureInFlightRef" |
  "physicsInteractionLocked" | "frozenCut" | "primitives" | "selectedCustomModel"
> & {
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly placementSession?: { readonly phase?: string };
};

interface Props {
  readonly h: Host;
  readonly actorId: string;
  readonly handSelection?: StageHandSelection;
  readonly onAdd: AddStageFurniture;
  readonly busy: boolean;
}

const options = STAGE_GRIP_CATALOG.map(item => item.entry).filter(canSelectStudioStageCatalogEntry);

function inspectGrip(h: Host, actorId: string) {
  if (!h.commitStageHandProp || h.open === false || h.selectedCustomModel?.id !== actorId) return null;
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (!ids || ids.size !== 1 || !ids.has(actorId)) return null;
  const { actor, models, poseReady } = readStageGripTarget(h, actorId);
  const resolve = createStageModelResolver(h);
  if (!actor?.modelId || actor.modelId !== h.selectedCustomModel.modelId || actor.linkedSourceId
    || stageSelectionIssue([...models, ...(h.primitives ?? [])], ids, h.effectivelyVisibleLayerIds)) return null;
  const identity = resolve(actor);
  if (identity.kind !== "character" || identity.locked || !supportsStageHandGrip(identity.contentHash)) return null;
  const props = models.flatMap(model => {
    if (model.parentId && model.parentId !== actor.id || model.linkedSourceId || !model.modelId) return [];
    const info = resolve(model);
    const entry = options.find(item => info.propAssetId === item.id && info.contentHash === "sha256:" + item.sha256);
    if (!entry || model.parentId && !model.handGrip) return [];
    return [{ model, entry, locked: info.locked || h.effectivelyVisibleLayerIds?.has(model.id) === false }];
  });
  const children = models.filter(model => model.parentId === actor.id);
  const ready = !actor.parentId && children.every(child => child.handGrip && props.some(prop => prop.model.id === child.id))
    && !h.primitives?.some(item => "parentId" in item && item.parentId === actorId);
  const blocked = h.frozenCut || h.isCapturing || h.captureInFlightRef?.current || h.isRestoringScene
    || h.isBatchRenderingShots || h.isTransforming || h.physicsInteractionLocked || h.placementSession?.phase === "preview";
  return { actor, modelId: actor.modelId, props, ready, poseReady, blocked };
}

export function StudioStageGripTools({ h, actorId, handSelection, busy, onAdd }: Props) {
  const bt = useBilingual("StudioStageGripTools");
  const poseHintId = useId();
  const anchor = useStageToolAnchor("props");
  const [localSide, setLocalSide] = useState<Side>("right");
  const hand = handSelection?.single ?? localSide;
  const choose = handSelection?.select ?? setLocalSide;
  const [failedHand, setFailedHand] = useState<Side | null>(null);
  if (failedHand && failedHand !== hand) setFailedHand(null);
  const current = useRef<{ h: Host; hand: Side } | null>(null);
  useLayoutEffect(() => {
    current.current = { h, hand };
    return () => { current.current = null; };
  });
  const state = inspectGrip(h, actorId);
  if (!state || !options.length) return null;
  const { props, modelId, blocked, ready, poseReady } = state;
  const poseHint = poseReady ? undefined : poseHintId;
  const disabled = Boolean(busy || blocked || !ready || !poseReady);
  const label = (side: Side) => side === "left" ? bt("왼손", "Left hand") : bt("오른손", "Right hand");
  const name = (id: string) => {
    const shape = stageGripShape(id);
    return shape ? bt(shape.ko, shape.en) : bt("소품", "Prop");
  };
  const compactName = (id: string) => {
    switch (stageGripShape(id)?.kind) {
      case "cup": return bt("커피", "Coffee");
      case "bouquet": return bt("꽃다발", "Flowers");
      case "cone": return bt("젤라토", "Gelato");
      case "satchel": return bt("가방", "Bag");
      default: return name(id);
    }
  };
  const held = props.find(prop => prop.model.handGrip?.side === hand);
  const other = hand === "left" ? "right" : "left";
  const loose = props.filter(prop => !prop.model.parentId && !prop.locked);
  const canSwitch = !props.some(prop => prop.model.handGrip?.side === other);
  const move = (prop: typeof props[number], side: Side, release = false) => {
    if (busy || blocked || prop.locked) return;
    if (!release && (!ready || !readStageGripTarget(h, actorId).poseReady)) return;
    const ok = gripStageHandProp(h, actorId, prop.model.id, prop.entry.id, side, release);
    setFailedHand(ok ? null : hand);
    if (ok && side !== hand) choose(side);
  };
  const add = (entry: typeof options[number]) => {
    if (disabled || held || !h.importMarketplaceModelFiles || !readStageGripTarget(h, actorId).poseReady) return;
    setFailedHand(null);
    const gripTarget = { actorId, actorModelId: modelId, hand, assetId: entry.id };
    onAdd(name(entry.id), [{ entry, gripTarget }], () => {
      const live = current.current?.hand === hand ? inspectGrip(current.current.h, actorId) : null;
      return Boolean(live?.ready && live.poseReady && !live.blocked && live.modelId === modelId
        && !live.props.some(prop => prop.model.handGrip?.side === hand));
    });
  };
  const title = bt("손에 소품 들기", "Hold a prop");
  const button = "min-h-11 min-w-11 touch-manipulation rounded-lg border border-line bg-panel px-1 py-1 text-xs font-semibold text-fg hover:border-accent disabled:opacity-55 " + STUDIO_FOCUS_RING;
  return (
    <section className="@container grid min-w-0 gap-1 text-fg [word-break:keep-all] [overflow-wrap:anywhere] sm:gap-2"
      {...anchor} tabIndex={-1} aria-label={title} aria-describedby={poseHint} data-testid="stage-grip-tools" data-stage-target="props">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="flex items-center gap-1.5 text-sm font-bold text-fg"><Hand aria-hidden size={15} />{title}</h4>
        <span className="text-xs text-fg-2">{bt("인물 기준", "Character’s side")}</span>
      </div>
      {poseHint && <p id={poseHint} role="status" className="text-xs leading-relaxed text-fg-2">
        {bt("정밀 편집 → 캐릭터 포즈 → 세부로 이동해 주세요. 비파괴 포즈 레이어에서 ‘레이어 적용’을 켜고 강도를 100%로 맞추면 소품을 들 수 있어요.",
          "To hold a prop, open Precision → Cast & Pose → Tools. Turn on Apply layer and set pose strength to 100%.")}
      </p>}
      <div role="group" aria-label={bt("소품을 들 손", "Holding hand")} className="grid grid-cols-2 gap-1.5">
        {(["left", "right"] as const).map(side => {
          const item = props.find(prop => prop.model.handGrip?.side === side);
          return <button key={side} type="button" disabled={busy} aria-pressed={hand === side} aria-describedby={poseHint}
            className={button + " aria-pressed:border-accent aria-pressed:bg-accent-soft"}
            onClick={() => { choose(side); setFailedHand(null); }}>
            {hand === side && <Check size={14} aria-hidden className="me-1 inline-block align-middle" />}
            {label(side)}{item && <span className="block font-normal">{name(item.entry.id)}</span>}
          </button>;
        })}
      </div>
      {!ready && !held ? <p role="status" className="text-xs text-fg-2">{bt("인물에 연결한 물체를 확인해 주세요.", "Check the objects grouped with this character.")}</p>
        : held ? (
          <>
            <p role="status" className="text-xs text-fg-2">
              {held.locked ? bt("소품의 잠금과 표시 상태를 확인하세요.", "Check the item’s lock and visibility.")
                : bt("인물과 함께 움직여요. 분리하면 소품은 제자리에 남아요.", "Moves with the character. Detach to leave it in place.")}
            </p>
            <div className="grid grid-cols-[0.9fr_1.2fr_1fr] gap-1.5">
              <button type="button" className={button} disabled={disabled || held.locked} aria-describedby={poseHint}
                onClick={() => move(held, hand)}>{bt("다시 맞추기", "Refit")}</button>
              <button type="button" className={button} disabled={disabled || !canSwitch || held.locked} aria-describedby={poseHint}
                onClick={() => move(held, other)}>
                {other === "left" ? bt("왼손으로 옮기기", "Move to left") : bt("오른손으로 옮기기", "Move to right")}
              </button>
              <button type="button" className={button + " flex items-center justify-center gap-1"}
                disabled={Boolean(busy || blocked || held.locked)} onClick={() => move(held, hand, true)}>
                <Unlink2 size={14} aria-hidden className="hidden shrink-0 sm:block" />{bt("손에서 분리", "Detach from hand")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1 @[205px]:grid-cols-3 @[285px]:grid-cols-5 @[330px]:gap-1.5">
              {options.map(entry => <StudioStageAddCard compact key={entry.id} testId={"stage-grip-" + entry.id}
                compactLabel={compactName(entry.id)}
                label={name(entry.id)} caption={hand === "left" ? bt("왼손에 들기", "Hold in left hand") : bt("오른손에 들기", "Hold in right hand")}
                thumbnail={stageGripShape(entry.id)?.kind === "satchel" ? entry.thumbnailUrl : WEBTOON_STAGE_FOLDER + "/catalog/" + entry.id + ".webp"}
                disabled={disabled || !h.importMarketplaceModelFiles} onAdd={() => add(entry)} />)}
            </div>
            {loose.length > 0 && <details className="min-w-0 rounded-lg border border-line bg-card px-2 open:pb-1">
              <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg">{bt("장면에 있는 소품 들기", "Use an item in this scene")}</summary>
              {loose.map(prop => <button key={prop.model.id} type="button" className={button + " mb-1 w-full [overflow-wrap:anywhere]"}
                disabled={disabled} aria-describedby={poseHint} onClick={() => move(prop, hand)}>{prop.model.name || name(prop.entry.id)}</button>)}
            </details>}
          </>
        )}
      {failedHand && <p role="alert" className="text-xs text-fg-2">
        {bt("손을 바꾸지 못했어요. 인물과 소품의 크기와 잠금을 확인하세요.", "Check character and prop size and lock status.")}
      </p>}
    </section>
  );
}
