"use no memo";
// 파일을 읽는 중에는 선택된 인물과 양손이 계속 바뀔 수 있다.
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Eye, Hand, Unlink2 } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioStageAddCard } from "./StudioStageAddCard";
import { StudioStageHandOff } from "./StudioStageHandOff";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { createStageModelResolver, supportsStageHandGrip } from "./studio-stage-model-identity";
import { stageToolScrollPanel } from "./useStageAssistantSheet";
import { alignStageTool, useStageToolAnchor } from "./useStageToolAnchor";
import type { StageHandSelection } from "./useStageHandSelection";
import { stageSelectionIssue } from "./studio-stage-selection";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { isStagePoseTarget, readStageGripTarget } from "./studio-stage-grip-occupancy";
import { stageGripShape } from "./studio-stage-grip-shapes";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StagePairGazeResult } from "./studio-stage-pair-gaze";
import { gripStageHandProp } from "./studio-unified-scene-graph-controller";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Side = "left" | "right";
type Host = Pick<StudioUnifiedStageHostLike,
  "importMarketplaceModelFiles" | "commitStageHandProp" | "commitStagePairGaze" | "open" | "readyCloneIds" | "failedCloneIds" |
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
  if (identity.kind !== "character" || identity.locked || !identity.contentHash || !supportsStageHandGrip(identity.contentHash)) return null;
  const props = models.flatMap(model => {
    if (model.parentId && model.parentId !== actor.id || model.linkedSourceId || !model.modelId) return [];
    const info = resolve(model);
    const entry = options.find(item => info.propAssetId === item.id && info.contentHash === "sha256:" + item.sha256);
    if (!entry || !info.contentHash || model.parentId && !model.handGrip) return [];
    return [{ model, modelId: model.modelId, contentHash: info.contentHash, entry,
      locked: info.locked || h.effectivelyVisibleLayerIds?.has(model.id) === false }];
  });
  const children = models.filter(model => model.parentId === actor.id);
  const ready = !actor.parentId && children.every(child => child.handGrip && props.some(prop => prop.model.id === child.id))
    && !h.primitives?.some(item => "parentId" in item && item.parentId === actorId);
  const blocked = h.frozenCut || h.isCapturing || h.captureInFlightRef?.current || h.isRestoringScene
    || h.isBatchRenderingShots || h.isTransforming || h.physicsInteractionLocked || h.placementSession?.phase === "preview";
  return { actor, models, modelId: actor.modelId, contentHash: identity.contentHash, props, ready, poseReady, blocked };
}

/** 한 손이 비면 위쪽에 손가락 도구가 다시 생긴다. 조작하던 줄이 가려질 때만 패널 안에서 이동한다. */
function returnToHand(hands: HTMLDivElement, actions: HTMLDivElement) {
  hands.querySelector<HTMLButtonElement>("button[aria-pressed=true]")?.focus({ preventScroll: true });
  const section = hands.closest("section");
  const content = section?.closest<HTMLElement>(".scene-assistant__panel-scroll");
  if (!section || !content) return;
  const panel = stageToolScrollPanel(content).getBoundingClientRect();
  const bottom = actions.getBoundingClientRect().bottom;
  if (hands.getBoundingClientRect().top < panel.top || bottom > panel.bottom) {
    alignStageTool(bottom - section.getBoundingClientRect().top + 2 <= panel.height ? section : hands, content);
  }
}

export function StudioStageGripTools({ h, actorId, handSelection, busy, onAdd }: Props) {
  const bt = useBilingual("StudioStageGripTools");
  const poseHintId = useId();
  const statusId = useId();
  const anchor = useStageToolAnchor("props");
  const [localSide, setLocalSide] = useState<Side>("right");
  const hand = handSelection?.single ?? localSide;
  const choose = handSelection?.select ?? setLocalSide;
  const [failedHand, setFailedHand] = useState<{ side: Side; actor: StudioStageModel } | null>(null);
  const [passed, setPassed] = useState<{ message: string; side: Side; prop: StudioStageModel } | null>(null);
  const [look, setLook] = useState<{
    actor: StudioStageModel; actorHash: string; target: StudioStageModel; targetHash: string; side: Side; result: StagePairGazeResult;
  }>();
  const state = inspectGrip(h, actorId);
  const held = state?.props.find(prop => prop.model.handGrip?.side === hand);
  if (passed && (held || hand !== passed.side || !state?.models.includes(passed.prop))) setPassed(null);
  const kind = held?.model.parentId === actorId ? stageGripShape(held.entry.id)?.kind : undefined;
  const canLook = !!h.commitStagePairGaze && (kind === "phone" || kind === "bouquet");
  if (failedHand && (failedHand.side !== hand || failedHand.actor !== state?.actor)) setFailedHand(null);
  if (look && (!canLook || look.side !== hand || look.actor !== state?.actor || look.target !== held?.model
    || look.actorHash !== state?.contentHash || look.targetHash !== held?.contentHash)) setLook(undefined);
  const hands = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<{ actorId: string; modelId: string; side: Side } | null>(null);
  const current = useRef<{ h: Host; hand: Side } | null>(null);
  useLayoutEffect(() => {
    current.current = { h, hand };
    const pending = returnFocus.current;
    returnFocus.current = null;
    if (pending && pending.actorId === actorId && pending.modelId === state?.modelId && pending.side === hand
      && hands.current && actions.current) returnToHand(hands.current, actions.current);
    return () => { current.current = null; };
  });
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
  const other = hand === "left" ? "right" : "left";
  const loose = props.filter(prop => !prop.model.parentId && !prop.locked);
  const canSwitch = !props.some(prop => prop.model.handGrip?.side === other);
  const lookLabel = kind === "phone" ? bt("휴대폰 쪽으로 고개 돌리기", "Turn head toward the phone")
    : bt("작약 꽃다발 쪽으로 고개 돌리기", "Turn head toward the peony bouquet");
  const turnHead = () => {
    if (!canLook || disabled || !held || held.locked || !h.commitStagePairGaze || !isStagePoseTarget(h, state.actor)) return;
    // 클릭 직전에 같은 손의 소품이나 같은 자리의 배역이 바뀌어도 새 대상을 대신 선택하지 않는다.
    const live = inspectGrip(h, actorId);
    const target = live?.props.find(item => item.model.id === held.model.id && item.model.parentId === actorId
      && item.model.handGrip?.side === hand && item.modelId === held.modelId && item.contentHash === held.contentHash);
    if (!live?.ready || !live.poseReady || live.blocked || !target || target.locked
      || live.modelId !== modelId || live.contentHash !== state.contentHash) return;
    const result = h.commitStagePairGaze({
      mode: "held", actors: [{ id: actorId, modelId, contentHash: live.contentHash }],
      target: { id: target.model.id, modelId: target.modelId, contentHash: target.contentHash, side: hand },
    });
    const { actor } = readStageGripTarget(h, actorId);
    setFailedHand(null);
    setLook(actor ? { actor, actorHash: live.contentHash, target: target.model, targetHash: target.contentHash, side: hand, result } : undefined);
  };
  const lookMessage = () => {
    switch (look?.result) {
      case "applied": return kind === "phone" ? bt("휴대폰 쪽으로 고개를 돌렸어요.", "Turned toward the phone.")
        : bt("꽃다발 쪽으로 고개를 돌렸어요.", "Turned toward the bouquet.");
      case "unchanged": return bt("이미 소품을 바라보고 있어요.", "Already looking at the prop.");
      case "turn": return bt("고개를 돌리기 어려워요. 자세를 바꿔 주세요.", "Try a pose that needs less head rotation.");
      case "distance": return bt("소품이 너무 가까워요. 다시 맞춰 주세요.", "The prop is too close. Try Refit.");
      case "pose": return bt("포즈를 켜고 강도를 100%로 맞춰 주세요.", "Enable the pose at 100% strength.");
      case "blocked": return bt("인물과 소품의 잠금과 표시 상태를 확인해 주세요.", "Check character and prop locks and visibility.");
    }
  };
  const move = (prop: typeof props[number], side: Side, release = false) => {
    if (busy || blocked || prop.locked) return;
    if (!release && (!ready || !readStageGripTarget(h, actorId).poseReady)) return;
    const ok = gripStageHandProp(h, actorId, prop.model.id, prop.entry.id, side, release);
    setLook(undefined);
    setFailedHand(ok ? null : { side: hand, actor: state.actor });
    if (ok && (release || side !== hand || !prop.model.handGrip)) returnFocus.current = { actorId, modelId, side };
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
      <div ref={hands} role="group" aria-label={bt("소품을 들 손", "Holding hand")} className="grid grid-cols-2 gap-1.5">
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
            <p id={statusId} role="status" className="text-xs text-fg-2">
              {held.locked ? bt("소품의 잠금과 표시 상태를 확인하세요.", "Check the item’s lock and visibility.")
                : lookMessage() ?? bt("인물과 함께 움직여요. 분리하면 소품은 제자리에 남아요.", "Moves with the character. Detach to leave it in place.")}
            </p>
            <div ref={actions} className={cn("grid gap-1.5", canLook
              ? "grid-cols-2 @[270px]:grid-cols-4" : "grid-cols-[0.9fr_1.2fr_1fr]")}>
              {canLook && <button type="button" aria-label={lookLabel} title={lookLabel}
                disabled={disabled || held.locked} aria-describedby={poseHint ?? (look || held.locked ? statusId : undefined)}
                className={cn(button, "flex flex-col items-center justify-center gap-0.5 border-accent/60 bg-accent-soft")}
                onClick={turnHead}>
                <Eye size={15} aria-hidden />
                {bt("고개 돌리기", "Turn head")}
              </button>}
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
            <StudioStageHandOff key={held.model.id} h={h} actorId={actorId} propId={held.model.id}
              assetId={held.entry.id} side={hand} disabled={disabled || held.locked}
              onPassed={(message, receiver) => {
                const prop = readStageGripTarget(h, actorId).models.find(item => item.id === held.model.id
                  && item.parentId === receiver.actorId && item.handGrip?.side === receiver.hand);
                setPassed(prop ? { message, prop, side: hand } : null);
                setLook(undefined);
                setFailedHand(null);
                returnFocus.current = { actorId, modelId, side: hand };
              }} />
          </>
        ) : (
          <>
            {passed && <p role="status" className="text-xs text-fg-2">{passed.message}</p>}
            <div ref={actions} className="grid grid-cols-2 gap-1 @[205px]:grid-cols-3 @[285px]:grid-cols-5 @[330px]:gap-1.5">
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
