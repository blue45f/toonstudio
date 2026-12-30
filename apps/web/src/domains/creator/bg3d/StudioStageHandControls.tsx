"use no memo";
import {
  ArrowRightLeft, ChevronDown, Coffee, Grab, GripVertical, Guitar, Hand, HandHelping, Pencil,
  Pointer, RotateCcw, Smartphone,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useStageToolAnchor } from "./useStageToolAnchor";
import { useStageCharacterSlider } from "./useStageCharacterSlider";
import type { StageHandSelection } from "./useStageHandSelection";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { HAND_QUICK_GRIP_PRESETS, applyMultiHandSyncToStageHost } from "./studio-head-guide-and-hand-sync";
import { applyStagePose, editableStageCharacter, type StageCharacterPoseHost } from "./studio-stage-character-controls";
import { StudioStageHandScan } from "./StudioStageHandScan";
import type { StageFingerPatch } from "./studio-stage-hand-scan";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { canEditStageHands, type readStageHeldProps } from "./studio-stage-grip-occupancy";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND, type StageHandValues } from "./studio-stage-hand-values";
import { STAGE_FLAT_HAND, STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { createStageModelResolver, stageHeroActorForHash, supportsStageHandGrip } from "./studio-stage-model-identity";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import {
  STAGE_POINTING_HAND, STUDIO_STAGE_HAND_POSE_PRESETS,
  type HandPosePresetId,
  type StageHandFingerPoseSpec,
} from "./studio-stage-proportion-ik-rig";

type Side = StageHandFingerPoseSpec["side"];
type HandState = ReturnType<typeof readStageHand>;
type Inputs = Partial<Record<HandState["side"], StageHandValues>>;
type HandEdit = {
  readonly id: string;
  readonly modelId?: string;
  readonly hash?: string | null;
  readonly rigs: readonly NonNullable<ReturnType<typeof stageHandRig>>[];
  readonly values: Inputs;
  readonly pose?: object;
  readonly pending?: readonly HandState[];
};
type Props = {
  readonly h: StageCharacterPoseHost & Parameters<typeof hasDrawingPalmContact>[0] & Pick<StudioUnifiedStageHostLike,
    "open" | "cutWorkId" | "cutDocumentKey" | "frozenCut" | "isTransforming" | "renderingThumbnail">;
  readonly joints: readonly StageJointDescriptorLike[];
  readonly held: ReturnType<typeof readStageHeldProps>;
  readonly handSelection?: StageHandSelection;
  readonly busy: boolean;
  readonly collapsible?: boolean;
  readonly onNotice?: (message: string) => void;
};

function VictoryIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 13v-1a2 2 0 0 1 4 0V9L7 4a1.7 1.7 0 0 1 3.2-1l2.6 6.2L16 3a1.7 1.7 0 0 1 3 1.5l-3.1 7.2" />
      <path d="M9 12v3a2 2 0 0 1-4 0v-2a1.5 1.5 0 0 0-3 0v2a8 8 0 0 0 16 0v-1a2 2 0 0 0-2-2h-3a2 2 0 0 0 0 4h1l-2 2" />
    </svg>
  );
}

const gestures = {
  "relaxed-natural": [HandHelping, "힘 빼기", "Relax"],
  "closed-fist": [Grab, "주먹", "Fist"],
  "index-point": [Pointer, "가리키기", "Point"],
  "phone-hold": [Smartphone, "휴대폰", "Phone"],
  "weapon-pen-grip": [Pencil, "펜 잡기", "Pen"],
  "open-spread": [Hand, "활짝 펴기", "Spread"],
  flat: [Hand, "하이파이브", "High five"],
  victory: [VictoryIcon, "브이", "Peace sign"],
} as const satisfies Record<HandPosePresetId | "victory" | "flat", readonly [typeof Hand | typeof VictoryIcon, string, string]>;

// 두 목록의 주먹·펼친 손·휴대폰은 한 번씩만 보인다.
const grips = HAND_QUICK_GRIP_PRESETS.filter(({ id }) =>
  id === "coffee-cup" || id === "guitar-neck" || id === "sword-hilt");
const sliders = [
  ["curl01", "손가락 쥐기", "Finger curl"],
  ["spread01", "손가락 벌림", "Finger spread"],
  ["thumbOpposition01", "엄지 맞섬", "Thumb opposition"],
] as const;

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-1.5 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:opacity-50 [word-break:keep-all]";
const tile = cn(button, "flex flex-col items-center justify-center gap-0.5 py-1 sm:gap-1 sm:py-1.5");

function samePose(hand: HandState, values: StageHandValues) {
  const active = hand.values;
  if (active?.keepIndexExtended && values.keepIndexExtended
    && hand.controls.every(key => active[key] === STAGE_POINTING_HAND[key])) return true;
  return active && hand.touched && active.gesture === values.gesture && hand.controls.every(key => active[key] === values[key])
    && (!hand.point || !!active.keepIndexExtended === !!values.keepIndexExtended);
}

export function StudioStageHandControls({ h, joints, held, handSelection, busy, onNotice, collapsible = false }: Props) {
  const bt = useBilingual("StudioStageHandControls");
  const uid = useId();
  const handAnchor = useStageToolAnchor("hands");
  const [localSide, setLocalSide] = useState<Side>("both");
  const preference = handSelection?.fingers ?? localSide;
  const select = handSelection?.select ?? setLocalSide;
  const [opened, setOpened] = useState(false);
  const actor = h.selectedCustomModel;
  const leftHeld = Boolean(held.left);
  const rightHeld = Boolean(held.right);
  const expanded = !collapsible || opened;
  const [last, setLast] = useState<HandEdit>();
  const offsets = actor?.pose?.joints;
  // 접을 때 역산만 멈춘다. 같은 배역·리그·포즈라면 쥐기 0%에서의 검지 선택도 유지한다.
  const hash = (expanded || last) && actor && h.selectedModelJoints === joints ? createStageModelResolver(h)(actor).contentHash : null;
  const verified = Boolean(supportsStageHandGrip(hash) || stageHeroActorForHash(hash));
  const rigs = useMemo(() =>
    (["left", "right"] as const).filter(side => side === "left" ? !leftHeld : !rightHeld)
      .map(side => stageHandRig(joints, side, verified)).filter(rig => rig !== null),
  [joints, leftHeld, rightHeld, verified]);
  // 다른 배역이나 실행 취소로 바뀐 포즈에는 방금 조절한 손의 값을 넘기지 않는다.
  const current = !h.isRestoringScene && actor && last && last.id === actor.id
    && last.modelId === actor.modelId && last.hash === hash && last.rigs === rigs && h.selectedModelJoints === joints
    && (!h.selectedIds || (h.selectedIds.size === 1 && h.selectedIds.has(actor.id)))
    && (last.pending || last.pose === actor.pose) ? last : undefined;
  const pending = current?.pose === actor?.pose ? current?.pending : undefined;
  const inputs = current?.values;
  const hands = useMemo(() => expanded
    ? pending ?? rigs.map(rig => readStageHand(rig, offsets ?? [], inputs?.[rig.side])) : [],
  [expanded, rigs, offsets, pending, inputs]);
  const first = hands[0];
  // 소품을 쥔 손은 편집에서만 뺀다. 이때 빈 손을 자동으로 소품의 대상으로 정하지 않는다.
  const side = first && hands.length === 1 ? first.side : preference;
  // 같은 동작 중에는 입력을 유지하고 손이나 모델이 바뀌면 이전 포인터의 캡처를 끊는다.
  const sliderScope = first && JSON.stringify([actor?.id, actor?.modelId, side]);
  const slider = useStageCharacterSlider(actor?.id, h.finishStageHandGesture, sliderScope);
  if (last && !current) setLast(undefined);
  else if (current?.pending && !pending) setLast({ ...current, pose: actor?.pose, pending: undefined });
  if (!actor || !h.updateCustomModelPose || !rigs.length) return null;
  const title = bt("손 모양", "Hand poses");
  const scope = rigs.length === 1 ? rigs[0].side === "left" ? bt("왼손", "Left") : bt("오른손", "Right")
    : bt("양손·손가락", "Hands and fingers");
  const toggle = collapsible && (
    <button type="button" className={cn(button, "flex w-full items-center justify-between gap-2 px-2.5")}
      data-stage-disclosure aria-label={title + " " + scope} aria-expanded={expanded} onClick={() => setOpened(value => !value)}>
      <span className="flex items-center gap-1.5"><Hand aria-hidden size={15} />{title}</span>
      <span className="flex min-w-0 items-center gap-1 text-xs font-normal">
        {scope}
        <ChevronDown aria-hidden size={15} className={cn("shrink-0", expanded && "rotate-180")} />
      </span>
    </button>
  );
  if (!first) return toggle ? <div {...handAnchor}>{toggle}</div> : null;

  const targets = hands.filter(hand => side === "both" || side === hand.side);
  const other = hands.find(hand => side !== "both" && hand.side !== side);
  const labels = { both: bt("양손", "Both"), left: bt("왼손", "Left"), right: bt("오른손", "Right") };
  const active = !actor.pose || (actor.pose.enabled && actor.pose.weight > 0);
  const gripLabel = (grip: typeof grips[number]) => grip.id === "sword-hilt"
    ? bt("손잡이", "Handle") : bt(grip.labelKo, grip.labelEn);
  const illustrated = hands.every(hand => hand.gestures.length > 0);
  const presets: { id: keyof typeof gestures; spec: StageHandValues }[] =
    STUDIO_STAGE_HAND_POSE_PRESETS.map(({ id, spec }) => ({
      id, spec: illustrated && id === "open-spread" ? STAGE_OPEN_HAND : spec,
    }));
  if (illustrated) presets.push({ id: "flat", spec: STAGE_FLAT_HAND }, { id: "victory", spec: STAGE_VICTORY_HAND });
  const names = targets.map(hand => {
    if (!hand.touched) return bt("기본", "Rest");
    const gesture = presets.find(({ spec }) => samePose(hand, spec));
    if (gesture) return bt(gestures[gesture.id][1], gestures[gesture.id][2]);
    const grip = grips.find(item => samePose(hand, item));
    return grip ? gripLabel(grip) : bt("직접 조절", "Custom");
  });
  const pressed = (values: StageHandValues) => active && targets.every(hand => samePose(hand, values));
  const custom = targets.some(hand => !hand.values);
  const remember = (changed: readonly HandState[], values: Inputs) => {
    // 한쪽을 초기화하거나 복사해도 반대쪽에서 선택한 검지와 벌림은 그대로 둔다.
    for (const hand of hands) {
      if (!changed.includes(hand) && hand.complete && hand.touched && hand.values && hand.rotationMode === "pose") {
        values[hand.side] = hand.values;
      }
    }
    if (!values.left && !values.right) { setLast(undefined); return; }
    const live = h.getSelectedCustomModel?.();
    const pose = live?.id === actor.id && live.modelId === actor.modelId && "pose" in live ? live.pose : null;
    // 정본을 동기 조회할 수 없는 경우에는 다음 포즈가 들어올 때 딱 한 번만 값을 대조한다.
    const applied = pose && typeof pose === "object" && pose !== actor.pose ? pose : undefined;
    setLast({ id: actor.id, modelId: actor.modelId, hash, rigs, values,
      pose: applied ?? actor.pose, pending: applied ? undefined : hands });
  };
  const editable = () => {
    if (busy || !canEditStageHands(h, actor, hands.map(hand => hand.side))) return false;
    const live = h.getSelectedCustomModel?.() ?? h.selectedCustomModel;
    if ((live && "pose" in live ? live.pose : undefined) !== actor.pose) return false;
    return !h.selectedModelJoints || (h.selectedModelJoints === joints && createStageModelResolver(h)(actor).contentHash === hash);
  };
  const commit = (
    selected: readonly HandState[],
    patch: StageFingerPatch | null,
    next: Inputs,
    continuous = false,
  ) => {
    if (!editable()) return false;
    const updated = applyStagePose(h, actor.id, current => {
      if (!patch) {
        const keys = new Set(selected.flatMap(hand => hand.keys));
        return { joints: current.joints.filter(joint => !keys.has(joint.jointKey)) };
      }
      // 이력은 배열 순서도 비교한다. 이미 있는 마디는 제자리에서 바꾸고 새 마디만 뒤에 붙인다.
      const remaining = new Map(patch.map(joint => [joint.jointKey, joint]));
      const joints = current.joints.map(joint => {
        const replacement = remaining.get(joint.jointKey);
        remaining.delete(joint.jointKey);
        return replacement ?? joint;
      });
      joints.push(...remaining.values());
      // 드래그만 한 동작으로 묶는다. 키보드·프리셋·복사·초기화는 입력마다 기록한다.
      return continuous ? { ...current, joints } : { joints };
    }, continuous ? "hand-drag" : undefined);
    if (updated) remember(selected, next);
    else if (!continuous) {
      onNotice?.(bt("손 모양이 그대로예요. 선택한 인물과 잠금을 확인해 주세요.", "Hand pose unchanged. Check the character and its lock."));
    }
    return updated;
  };
  const edit = (
    selected: readonly HandState[],
    change: ((hand: HandState) => StageHandValues | null) | null,
    continuous = false,
  ) => {
    if (!change) return commit(selected, null, {});
    const patch: StageFingerPatch[number][] = [];
    const next: Inputs = {};
    for (const hand of selected) {
      const values = change(hand);
      if (!values || (values.gesture && (!verified || h.selectedModelJoints !== joints))) return;
      const fingers = hand.pose(values);
      if (!fingers.length) return;
      if (hand.complete) next[hand.side] = values;
      patch.push(...fingers);
    }
    return commit(selected, patch, next, continuous);
  };
  const adjust = (change: Partial<StageHandValues>, continuous = false) =>
    edit(targets, hand => hand.values && { ...hand.values, ...change }, continuous);
  const point = targets.every(hand => hand.values?.keepIndexExtended);
  const mixedPoint = !point && targets.some(hand => hand.values?.keepIndexExtended);
  const source = targets[0]?.values;
  const scanHand = side !== "both" && targets[0]?.complete ? targets[0] : null;
  const scanAllowed = () => active && !busy && h.open !== false && !h.frozenCut && !h.isTransforming
    && !h.isRestoringScene && !h.renderingThumbnail && !h.isCapturing && !h.captureInFlightRef?.current
    && !h.physicsInteractionLocked && !h.isBatchRenderingShots && !h.isUploadingModel && !h.applyingTemplateId
    && !h.deletingModelId && !h.dollyZoom?.isActive() && h.effectivelyVisibleLayerIds?.has(actor.id) !== false
    && editableStageCharacter(h)?.id === actor.id;
  const canScan = scanAllowed();
  const touching = () => {
    if (!scanHand || !actor.pose?.enabled || actor.pose.weight !== 1) return false;
    const raised = highFiveShoulder(joints, actor.pose.joints);
    if (!raised) return hasDrawingPalmContact(h);
    const shoulder = scanHand.side === "left" ? "LeftShoulder" : "RightShoulder";
    return joints.some(joint => joint.key === raised.key && joint.name.endsWith(shoulder));
  };
  const scene = h.physicsRuntimeSourceRef?.current;

  const controls = (
    <fieldset aria-label={title} disabled={busy} className="min-w-0 space-y-2 border-t border-line pt-3" data-testid="unified-independent-hand-pose-panel">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="text-xs font-semibold text-fg">{collapsible ? bt("손가락 조절", "Fingers") : title}</h4>
        <button
          type="button"
          disabled={!active || !targets.some(hand => hand.touched)}
          onClick={() => edit(targets, null)}
          className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-fg-2 hover:bg-raised disabled:opacity-50"
        >
          <RotateCcw size={13} aria-hidden />
          {bt("손가락 초기화", "Reset fingers")}
        </button>
      </div>
      <div className="flex gap-1" role="group" aria-label={bt("조절할 손", "Choose a hand")}>
        {(["left", "both", "right"] as const).filter(key => hands.length === 2 || key === first.side).map(key => (
          <button
            type="button" key={key} aria-pressed={side === key}
            className={cn(button, "flex-1 touch-manipulation")} onClick={() => select(key)}
          >{labels[key]}</button>
        ))}
        {collapsible && (leftHeld || rightHeld) && (
          <span className={cn("flex flex-1 items-center justify-center text-xs text-fg-2 [word-break:keep-all]", leftHeld && "order-first")}>
            {leftHeld ? bt("왼손에 소품을 들고 있어요", "Left hand holds a prop")
              : bt("오른손에 소품을 들고 있어요", "Right hand holds a prop")}
          </span>
        )}
      </div>
      {canScan && side === "both" && hands.some(hand => hand.complete) && (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("한쪽 손을 고르면 카메라로 손 모양을 스캔할 수 있어요.", "Choose one hand to scan it with your camera.")}
        </p>
      )}
      {scanHand && canScan && (touching() ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("손바닥이 맞닿은 자세를 유지하려면 손 스캔을 사용할 수 없어요.",
            "Scanning is unavailable while the palms are touching.")}
        </p>
      ) : (
        <StudioStageHandScan key={JSON.stringify([h.cutWorkId, h.cutDocumentKey, sliderScope, hash])} hand={scanHand} joints={joints}
          scene={scene} pose={actor.pose}
          isCurrent={() => editable() && h.physicsRuntimeSourceRef?.current === scene && scanAllowed() && !touching()}
          onApply={patch => commit([scanHand], patch, {})} />
      ))}
      {active && side === "both" && names[0] !== names[1] && (
        <p className="flex flex-wrap justify-between gap-1 text-xs text-fg-2 [word-break:keep-all]">
          <span>{labels.left} · {names[0]}</span><span>{labels.right} · {names[1]}</span>
        </p>
      )}
      <div role="group" aria-label={bt("손 모양 프리셋", "Hand presets")} className="grid grid-cols-6 gap-1.5">
        {presets.map(({ id, spec }, index) => {
          const [Icon, ko, en] = gestures[id];
          return (
            <button
              type="button" key={id} className={cn(tile, illustrated && index >= 6 ? "col-span-3" : "col-span-2")}
              aria-pressed={pressed(spec)}
              data-testid={`unified-hand-preset-${id}`} onClick={() => edit(targets, () => spec)}
            ><Icon size={16} aria-hidden />{bt(ko, en)}</button>
          );
        })}
        {grips.map(grip => {
          const Icon = grip.id === "coffee-cup" ? Coffee : grip.id === "guitar-neck" ? Guitar : GripVertical;
          return (
            <button
              type="button" key={grip.id} className={cn(tile, "col-span-2")} aria-pressed={pressed(grip)}
              data-testid={`unified-hand-pose-chip-${grip.id}`}
              onClick={() => {
                if (!editable()) return;
                const synced = applyMultiHandSyncToStageHost(h, grip.id, side);
                if (!synced.syncedActorCount) onNotice?.(bt(synced.summaryKo, synced.summaryEn));
                else remember(targets, side === "both" ? { left: grip, right: grip } : { [side]: grip });
              }}
            >
              <Icon size={16} aria-hidden />
              {gripLabel(grip)}
            </button>
          );
        })}
      </div>
      {!active || custom ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {!active ? bt("손 모양을 고르면 포즈가 다시 켜져요.", "Picking a hand pose turns the pose layer back on.")
            : bt("마디를 따로 조절한 손이에요. 손 모양을 고르면 세부 조절을 시작할 수 있어요.",
              "These joints were posed individually. Choose a hand pose to fine-tune it.")}
        </p>
      ) : (
        <details className="group/hand rounded-lg border border-line bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-2.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            {bt("손가락 미세 조절", "Fine-tune fingers")}
            <ChevronDown size={15} className="group-open/hand:rotate-180" aria-hidden />
          </summary>
          <div key={sliderScope} className="space-y-1.5 border-t border-line p-2.5">
            {sliders.map(([key, ko, en]) => {
              if (!targets.every(hand => hand.controls.includes(key))) return null;
              const amounts = targets.map(hand => Math.round((hand.values?.[key] ?? 0) * 100));
              const value = amounts[0] ?? 0;
              const display = amounts.length < 2 || amounts[1] === value ? `${value}%`
                : `${labels.left} ${value}% · ${labels.right} ${amounts[1]}%`;
              const id = `${uid}-${key}`;
              return (
                <div className="text-xs text-fg-2" key={key}>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label htmlFor={id}>{bt(ko, en)}</label>
                    <span className="font-semibold tabular-nums text-fg" aria-hidden>{display}</span>
                  </div>
                  <input
                    id={id} type="range" min={key === "spread01" ? -30 : 0} max={100} step={1}
                    value={value} aria-valuetext={display}
                    {...slider((value, dragging) => adjust({ [key]: value / 100 }, dragging))}
                    className="block min-h-11 w-full accent-accent"
                  />
                </div>
              );
            })}
            {targets.every(hand => hand.point) && (
              <button
                type="button" className={cn(button, "w-full")} aria-pressed={mixedPoint ? "mixed" : point}
                disabled={!targets.some(hand => hand.values?.curl01)}
                onClick={() => adjust({ keepIndexExtended: !point, gesture: undefined })}
              >
                {bt("검지만 펴기", "Extend index finger")}
                {mixedPoint && <span aria-hidden> · {bt("한쪽만", "One hand")}</span>}
              </button>
            )}
            {other && source && (
              <button
                type="button" className={cn(button, "flex w-full items-center justify-center gap-1.5")}
                disabled={!targets[0]?.touched} onClick={() => edit([other], () => source)}
              >
                <ArrowRightLeft size={14} aria-hidden />
                {other.side === "right" ? bt("오른손에 복사", "Copy to right hand") : bt("왼손에 복사", "Copy to left hand")}
              </button>
            )}
          </div>
        </details>
      )}
    </fieldset>
  );
  return collapsible ? <div {...handAnchor}>{toggle}{controls}</div> : controls;
}
