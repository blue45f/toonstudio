import { planCharacterWardrobeChange, projectCharacterGarmentLook } from "../application/character-garment-look-plan";
import { writeCharacterBody } from "../application/character-document-body";
import { startCharacterPrecisionGesture } from "./character-precision-gesture";
import { presetNoticeCopy } from "./character-preset-copy";
import { sameValue } from "../application/character-authoring-sections";
import { canApplyCharacterRoleLook, characterRoleAccessoryPlacement, matchesCharacterRoleLook, planCharacterRoleLook } from "./character-role-look-plan";
import { useCharacterRoleWardrobe } from "./use-character-role-wardrobe";
import { VRM } from "@pixiv/three-vrm";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Quaternion } from "three";

import { planCharacterSlotApply, planCharacterSlotClear, planCharacterSlotRemove, planCharacterSlotSelection } from "../sculpt-workspace/character-sculpt-apply-plan";
import { canEditCharacterAccessories, characterAccessoryEntry, editCharacterAccessory, validateCharacterAccessorySteps } from "../sculpt-workspace/character-accessory-settings";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { normalizeCharacterHex } from "../sculpt-workspace/character-sculpt-precision";
import { deriveCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { projectCharacterRecipeV1 } from "../document/character-document";
import { planShaperGradeRecommend, restoreShaperSession, serializeShaperSession, shaperCharacterFromRecipe } from "../sculpt-workspace/character-sculpt-grade-bridge";
import { POSER_FINGER_BONES } from "../../studio-pose-presets";
import { createStudioVrmHandPose, STUDIO_VRM_HAND_POSE_TYPES } from "../../vrm/studio-vrm-hand-poses";
import { fitStudioVrmHandPresetEdits } from "../../vrm/studio-vrm-hand-preset-contact";
import { createAutoGripFingerOverrides } from "../../vrm/studio-vrm-prop-rig";
import { HAND_COMPARISON_PREFIX, handComparisonPose } from "../pose-document/character-hand-comparison";
import { projectCharacterHostFingerBones } from "../runtime/character-finger-authoring-projection";
import { planCharacterPoseAuthoringInput } from "../runtime/character-pose-authoring-input";
import { createCharacterPoseIntensitySession } from "../runtime/character-pose-intensity";
import { characterPosePresetHands, resolveCharacterPosePresetDocument } from "../runtime/character-pose-preset-document";
import { characterPoseFingerBones } from "../pose-document/character-pose-runtime-adapter";
import type { FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import { matchesCharacterShaperPatch } from "../sculpt-workspace/character-sculpt-custom-quality";
import { planCharacterPresetApplication } from "../sculpt-workspace/character-sculpt-preset-plan";
import { characterDocumentHair, characterDocumentCompatibilityView, characterDocumentRecipe, characterDocumentSnapshot, planCharacterDocumentSteps } from "../application/character-sculpt-document-plan";

import type { CharacterExpressionEdit, CharacterPoseEdit, CharacterShaperBinding, CharacterShaperCommitResult, CharacterShaperPrecisionStep, CharacterSlotCommitOptions } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { CharacterApplyPlan, CharacterApplyStep, CharacterHostSnapshot, CharacterRecipe, CharacterSlotEntry } from "../sculpt-workspace/character-sculpt-contract";
import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";
import type { CharacterDocumentV3 } from "../document/character-document-document";

type Hand = "left" | "right";
export type CharacterPoseHandSources = WeakMap<FingerRotationMap, {
  readonly presetHands: readonly Hand[];
  readonly manualHands: readonly Hand[];
}>;
const sides = ["left", "right"] as const;

function handContext(document: CharacterDocumentV3, h: StudioVrmPoserHost, cutFingers?: FingerRotationMap) {
  return {
    lockedBones: h.lockedPoseBones, cutFingers, currentFingers: h.fingerEdits,
    selectedHands: sides.filter(side => document.recipe.handPose[side]),
    heldHands: sides.filter(side => {
      const hand = `${side}Hand`;
      return h.ikConstraints?.some(pin => pin.effector === hand && pin.enabled)
        || h.vrmPropItems?.some(item => item.bone === hand || (item.rig?.secondary?.enabled && item.rig.secondary.bone === hand));
    }),
  };
}

function handSelection(document: CharacterDocumentV3, side: Hand) {
  const fingers = Object.entries(characterPoseFingerBones(document.pose)).filter(([name]) => name.startsWith(side));
  return JSON.stringify([document.recipe.handPose[side], fingers]);
}

type PoseBones = CharacterDocumentV3["pose"]["bones"];

function sameFingerRotations(names: readonly string[], before: PoseBones, after: PoseBones): boolean {
  return names.every(name => {
    const a = before[name], b = after[name];
    if (!a || !b) return a === b;
    return new Quaternion(...a).angleTo(new Quaternion(...b)) <= 1e-6;
  });
}

/** 같은 손을 다시 골라도 계산 횟수·잠금 안내만으로 실행 취소가 쌓이거나 다시 실행이 사라지지 않게 한다. */
function handChanged(before: CharacterDocumentV3, after: CharacterDocumentV3, side: Hand): boolean {
  if (!sameValue(before.recipe.handPose[side], after.recipe.handPose[side])
    || Boolean(before.pose.presetHands?.includes(side)) !== Boolean(after.pose.presetHands?.includes(side))) return true;
  return !sameFingerRotations(POSER_FINGER_BONES.filter(name => name.startsWith(side)), before.pose.bones, after.pose.bones);
}

/** 표정만 갱신한다. 섞은 표정에 이전 카드가 남거나 입·눈 등 다른 파츠가 다시 선택되지 않게 한다. */
function editExpression(
  base: CharacterDocumentV3, snapshot: CharacterHostSnapshot, supported: readonly string[], edit: CharacterExpressionEdit | null,
): CharacterDocumentV3 {
  const before = base.expression.weights;
  const patch: Readonly<Record<string, number>> = edit?.kind === "expression-weight"
    ? { [edit.name]: edit.value } : edit?.weights ?? {};
  const weights: Record<string, number> = edit ? { ...before } : {};
  let changed = edit === null && Object.keys(before).length > 0;
  for (const [name, value] of Object.entries(patch)) {
    if (!supported.includes(name) || !Number.isFinite(value) || value < 0 || value > 1) return base;
    if ((before[name] ?? 0) === value) continue;
    changed = true;
    if (value === 0) delete weights[name];
    else weights[name] = value;
  }
  if (!changed) return base;
  // 기존 카탈로그와 동일한 기준으로 가중치에서 카드를 찾는다. 사용자 조합에는 카드가 없다.
  const derived = deriveCharacterRecipe({ ...snapshot, activeExpressionId: null, expressionWeights: weights });
  const selection = projectCharacterRecipeV1(derived).slots.expression;
  const entry = selection && findCharacterSlotEntry(selection.entryId);
  const activeEntryId = entry?.apply.kind === "expression" ? `preset:${entry.apply.presetId}` : null;
  const slots = { ...base.recipe.slots };
  if (selection) slots.expression = selection;
  else delete slots.expression;
  return { ...base, expression: { ...base.expression, activeEntryId, weights }, recipe: { ...base.recipe, slots } };
}

/** UI는 V3에서만 읽고 명령을 만든다. 호스트 변경은 별도 no-history 재생기가 수행한다. */
export function useCharacterDocumentBinding(
  runtime: CharacterShaperBinding, authoring: CharacterAuthoringAuthorityHookResult,
  h: StudioVrmPoserHost, cutFingers?: FingerRotationMap, handSources?: CharacterPoseHandSources,
): CharacterShaperBinding {
  const baseline = useRef<{ session: object; document: CharacterDocumentV3 } | null>(null);
  const roleWardrobeEdit = useCharacterRoleWardrobe(authoring, h);
  const sequence = useRef(0);
  const session = authoring.authority.documentSession;
  const precisionOwner = useMemo(() => ({ authority: authoring.authority, session, vrm: h.vrm }), [authoring.authority, session, h.vrm]);
  const preview = authoring.snapshot.previewCommandId;
  const compareActive = preview?.startsWith("shaper.compare/") ?? false;
  const previewEntryId = preview?.startsWith("shaper.preview/") ? preview.slice("shaper.preview/".length) : null;
  const document = authoring.snapshot.document;
  const intensitySession = useMemo(() => precisionOwner.vrm instanceof VRM
    ? createCharacterPoseIntensitySession(precisionOwner.vrm) : null, [precisionOwner]);
  const lockedBones: readonly string[] | undefined = h.lockedPoseBones;
  const intensity = useMemo(() => intensitySession?.(document.pose, lockedBones ?? []), [intensitySession, document.pose, lockedBones]);
  const recipe = useMemo(() => characterDocumentRecipe(document, runtime.handSide), [document, runtime.handSide]);
  const snapshot = useMemo(() => characterDocumentSnapshot(document, runtime.profile, runtime.handSide), [document, runtime.profile, runtime.handSide]);
  const busyReason = runtime.busyReason ?? (!authoring.hydrated ? authoring.persistenceError ?? "캐릭터 원본을 복원하는 중이에요." : null);
  // 복원이 늦으면 같은 문서 ID의 임시 원고가 먼저 열린다. 비교·되돌리기 기준은 복원한 세션을 따른다.
  useLayoutEffect(() => {
    if (authoring.hydrated && authoring.authority.documentSession === session && baseline.current?.session !== session) {
      baseline.current = { session, document: authoring.authority.getSnapshot().document };
    }
  }, [authoring.authority, authoring.hydrated, session]);

  // 드래그 중인 미리보기와 호스트 갱신은 제외하고 확정된 원고끼리만 대조한다.
  const originalDocument = baseline.current?.session === session ? baseline.current.document : document;
  const fingerPreview = useMemo(() => {
    if (document.pose === originalDocument.pose) return null;
    const grip = h.vrmPropItems?.length ? createAutoGripFingerOverrides(h.vrmPropItems, undefined, h.effectivePropRigMetrics) : {};
    return handComparisonPose(document.pose, originalDocument.pose, runtime.handSide, [...(lockedBones ?? []), ...Object.keys(grip)]);
  }, [document.pose, originalDocument.pose, runtime.handSide, lockedBones, h.vrmPropItems, h.effectivePropRigMetrics]);
  const hairSettingsChanged = useMemo(() => {
    const original = originalDocument.recipe.slots.hair;
    const current = document.recipe.slots.hair;
    // 카드 교체와 기본색·끝색 변경은 레시피에서 직접 확인한다.
    if (original?.entryId !== current?.entryId || original?.overrides === current?.overrides) return false;
    const before = characterDocumentHair(originalDocument);
    const after = characterDocumentHair(document);
    return !matchesCharacterShaperPatch(before, after) || !matchesCharacterShaperPatch(after, before);
  }, [document, originalDocument]);

  const dispatchTarget = useCallback((target: CharacterDocumentV3, label: string, previewId?: string, sessionEdit?: CharacterAuthoringSessionEdit) => {
    const current = authoring.authority.getSnapshot().document;
    if (authoring.authority.documentSession !== session) {
      return { status: "invalid" as const, reason: "원고가 다시 열렸어요. 현재 캐릭터에서 다시 선택해 주세요." };
    }
    const command = { commandId: previewId ?? `shaper.edit/${++sequence.current}`, label, source: "user" as const,
      expectedDocumentId: current.documentId, expectedRevision: current.revision, operations: [{ kind: "restore-document" as const, document: target }] };
    return previewId ? authoring.beginPreview(command) : authoring.authority.dispatch(command, sessionEdit);
  }, [authoring, session]);
  const poseLocked = Boolean(h.webcamActive || h.persistentIkReconciling || !intensity);
  const hands = h.vrm instanceof VRM
    ? characterPosePresetHands(h.vrm, document.pose, handContext(document, h, cutFingers)) : null;
  const manualHands = hands?.manualHands ?? [];
  // 고급 편집은 손가락 맵을 통째로 교체한다. 이력의 복사본에도 같은 출처를 연결하되 저장용 VRM 값은 건드리지 않는다.
  useLayoutEffect(() => {
    const ref = h.poseHandPolicyRef;
    if (!ref || !handSources || !hands || !authoring.hydrated) return;
    const source = { presetHands: document.pose.presetHands ?? [], manualHands: hands.manualHands.map(item => item.side) };
    ref.current = {
      keptHands: hands.keep,
      recordSnapshot(edits) { handSources.set(edits, source); },
      recordPreset(edits, applied) {
        if (h.fingerEdits) handSources.set(h.fingerEdits, source);
        const presetHands = sides.filter(side => source.presetHands.includes(side) || applied.some(name => name.startsWith(side)));
        handSources.set(edits, { ...source, presetHands });
      },
      recordHand(previous, edits, side) {
        const before = handSources.get(previous) ?? source;
        handSources.set(edits, {
          presetHands: before.presetHands.filter(item => item !== side),
          manualHands: sides.filter(item => item === side || before.manualHands.includes(item)),
        });
      },
    };
    return () => { ref.current = null; };
  }, [authoring.hydrated, document.pose.presetHands, h.fingerEdits, h.poseHandPolicyRef, handSources, hands]);
  // 강도 조절·다른 부위 편집에는 선택을 유지하고, 손을 새로 조정하거나 포즈에 연결하면 다시 유지가 기본이다.
  const [requests, setRequests] = useState<readonly { owner: object; side: Hand; selection: string }[]>([]);
  const pending = requests.filter(item => item.owner === precisionOwner
    && manualHands.some(hand => hand.side === item.side) && item.selection === handSelection(document, item.side));
  if (requests.length !== pending.length) setRequests(pending);
  const poseHandChoices = manualHands.map(({ side, blocked }) => ({
    side, keep: !pending.some(item => item.side === side),
    blocked: blocked || poseLocked || Boolean(h.vrmCreativeReadOnly || (preview && !previewEntryId)),
  }));
  const matchHands = poseHandChoices.filter(hand => !hand.keep && !hand.blocked).map(hand => hand.side);
  const commitPoseEdit = (value: CharacterPoseEdit, label: string) => {
    const current = authoring.authority.getSnapshot();
    if (busyReason || current.previewDocument || current.document !== document || poseLocked || !intensity) return;
    try {
      const edit = intensity.adjust(document, value, handContext(document, h, cutFingers));
      if ("sessionEdit" in edit) dispatchTarget(edit.document, label, undefined, edit.sessionEdit);
    } catch (error) {
      h.setJointHandleStatus?.(error instanceof Error ? error.message : "포즈를 적용하지 못했어요.");
    }
  };
  const prepareEdit = (
    current: CharacterDocumentV3, steps: readonly CharacterApplyStep[], colors: Partial<CharacterRecipe["colors"]> = {},
    expression?: CharacterDocumentV3["expression"], card?: CharacterSlotEntry,
  ): { target: CharacterDocumentV3; changedHands?: Hand[] } => {
    if (steps.some(step => (step.kind === "prop-add" || step.kind === "prop-remove") && characterAccessoryEntry(step.propId))
      && !canEditCharacterAccessories(h, runtime.profile.propsReady)) throw new Error("이 모델에서는 액세서리를 편집할 수 없어요.");
    validateCharacterAccessorySteps(steps, h.vrmPropItems);
    const poseStep = steps.findLast((step) => step.kind === "pose-preset");
    const source = h.vrm;
    const handOverrides = new Map<Hand, CharacterDocumentV3["recipe"]["handPose"][Hand]>();
    let pose: CharacterDocumentV3["pose"] | undefined;
    if (source instanceof VRM) for (const step of steps) {
      if (step.kind !== "hand-pose") continue;
      const kind = STUDIO_VRM_HAND_POSE_TYPES.find((value) => value === step.poseType);
      if (!kind) throw new Error("손 모양 프리셋을 찾을 수 없어요.");
      const previous = pose ?? current.pose;
      const handSource = card?.apply.kind === "hand-pose" ? "card" : undefined;
      const { locked } = characterPosePresetHands(source, previous, { lockedBones: h.lockedPoseBones });
      const available = POSER_FINGER_BONES.filter(name =>
        (step.side === "both" || name.startsWith(step.side)) && source.humanoid.getNormalizedBoneNode(name));
      if (!available.length) throw new Error(presetNoticeCopy("선택한 손에 손가락 마디가 없어요.", "No finger joints on the selected hand."));
      const fingers: FingerRotationMap = {};
      const selected = new Set<Hand>();
      const partial = new Map<Hand, { names: readonly string[]; expected: PoseBones }>();
      for (const side of sides) {
        if (step.side !== "both" && step.side !== side) continue;
        const names = available.filter(name => name.startsWith(side));
        if (names.every(name => locked.has(name))) {
          handOverrides.set(side, current.recipe.handPose[side]);
          continue;
        }
        selected.add(side);
        handOverrides.delete(side);
        const hand = createStudioVrmHandPose(side, kind, handSource);
        if (names.some(name => locked.has(name))) {
          // 잠긴 마디를 뺀 주먹은 모델별 접촉 보정이 생략된다. 이미 맞는 손은 다시 풀지 않고 카드만 선택한다.
          const fitted = fitStudioVrmHandPresetEdits(source, side, kind, hand);
          const expected = projectCharacterHostFingerBones(source, fitted, { manualHands: [side] });
          if (sameFingerRotations(names, previous.bones, expected)) continue;
          partial.set(side, { names, expected });
        }
        Object.assign(fingers, hand);
      }
      // 저장한 조합은 양손이 별도 명령일 수 있다. 한쪽이 전부 잠겨도 반대쪽은 계속 적용한다.
      if (!selected.size) continue;
      const prepared = Object.keys(fingers).length ? planCharacterPoseAuthoringInput({
        source, previous, kind: "manual", bones: {}, fingers, handPreset: kind, lockedBones: h.lockedPoseBones,
      }) : previous;
      for (const [side, { names, expected }] of partial) {
        if (sameFingerRotations(names, prepared.bones, expected)) continue;
        // 바뀔 마디만 잠겨 있었다면 원래 카드와 전신 포즈 연결을 모두 지킨다.
        const unchanged = sameFingerRotations(names, previous.bones, prepared.bones);
        if (unchanged) selected.delete(side);
        handOverrides.set(side, unchanged ? current.recipe.handPose[side] : undefined);
      }
      pose = selected.size ? {
        ...prepared, poseId: previous.poseId, source: previous.source,
        ...(previous.presetHands ? { presetHands: previous.presetHands.filter(side => !selected.has(side)) } : {}),
      } : previous;
    }
    // 조합에 든 손 카드까지 먼저 반영해 손을 얹을 때 실제 모양으로 잰다.
    if (poseStep) {
      const requested = card?.apply.kind === "pose" && steps.length === 1 && current === document ? matchHands : [];
      pose = resolveCharacterPosePresetDocument(h.vrm, poseStep.presetId, pose ?? current.pose, poseStep.mirror, {
        ...handContext(current, h, cutFingers), matchHands: requested,
      });
      // 실제로 포즈가 맡은 손만 같은 원고 명령에서 비운다. 취소하거나 명령이 거절되면 원본은 그대로다.
      if (requested.length) {
        const handPose = { ...current.recipe.handPose };
        for (const side of requested) if (pose.presetHands?.includes(side)) delete handPose[side];
        current = { ...current, recipe: { ...current.recipe, handPose } };
      }
    }
    const handsOnly = steps.length > 0 && steps.every(step => step.kind === "hand-pose")
      && !expression && !Object.keys(colors).length;
    if (handsOnly && !pose && handOverrides.size) {
      throw new Error(presetNoticeCopy("선택한 손의 모든 마디가 잠겨 있어요.", "All selected finger joints are locked."));
    }
    let target = planCharacterDocumentSteps(current, runtime.profile, runtime.handSide, steps, colors, expression, { pose });
    if (handOverrides.size) {
      const handPose = { ...target.recipe.handPose };
      for (const [side, selection] of handOverrides) {
        if (selection) handPose[side] = selection;
        else delete handPose[side];
      }
      target = { ...target, recipe: { ...target.recipe, handPose } };
    }
    if (!handsOnly) return { target };
    const changedHands = sides.filter(side => handChanged(current, target, side));
    return { target: changedHands.length ? target : current, changedHands };
  };
  const planSteps = (...args: Parameters<typeof prepareEdit>) => prepareEdit(...args).target;
  const context = () => {
    const current = authoring.authority.getSnapshot().document;
    return {
      snapshot: current === document ? snapshot : characterDocumentSnapshot(current, runtime.profile, runtime.handSide),
      handSide: runtime.handSide,
    };
  };
  const planEntry = (entry: CharacterSlotEntry, options?: CharacterSlotCommitOptions) =>
    planCharacterSlotSelection(entry, runtime.profile, context(), options);
  const execute = (
    plan: CharacterApplyPlan, previewId?: string, gazeEdit?: CharacterAuthoringSessionEdit, entry?: CharacterSlotEntry,
  ): CharacterShaperCommitResult => {
    if (authoring.authority.documentSession !== session) return { ok: false, plan, reason: "캐릭터 원고가 다시 열렸어요." };
    if (busyReason) return { ok: false, plan, reason: busyReason };
    if (plan.availability.status === "unavailable") return { ok: false, plan, reason: plan.availability.reason };
    if (authoring.authority.getSnapshot().previewDocument) return { ok: false, plan, reason: "미리보기를 적용하거나 취소해 주세요." };
    try {
      const current = authoring.authority.getSnapshot().document;
      // 저장된 조합 안의 손 명령과 사용자가 직접 누른 ‘기본’ 카드를 구분한다.
      const { target, changedHands } = prepareEdit(current, plan.steps, plan.colors, undefined, entry);
      // 적용 결과는 처음에 선택한 범위와 다를 수 있다. 손 선택 자체는 다음 카드에도 그대로 둔다.
      if (changedHands) {
        const [side, other] = changedHands;
        if (!side) return { ok: true, plan: { ...plan, steps: [] }, reason: null };
        if (!other) plan = { ...plan, steps: plan.steps.map(step => step.kind === "hand-pose" ? { ...step, side } : step) };
      }
      const receipt = dispatchTarget(target, plan.label, previewId, gazeEdit);
      return { ok: receipt.status === "applied" || receipt.status === "noop", plan, reason: receipt.status === "applied" || receipt.status === "noop" ? null : receipt.reason };
    } catch (error) { return { ok: false, plan, reason: error instanceof Error ? error.message : "캐릭터 명령을 계산하지 못했어요." }; }
  };
  const precision = (steps: readonly CharacterApplyStep[], label: string, colors: Partial<CharacterRecipe["colors"]> = {}) => {
    const current = authoring.authority.getSnapshot();
    if (busyReason || current.previewDocument) return false;
    const receipt = dispatchTarget(planSteps(current.document, steps, colors), label);
    return receipt.status === "applied" || receipt.status === "noop";
  };
  const cancelPreview = useCallback(() => {
    if (authoring.authority.documentSession === session) authoring.authority.cancelPreview();
  }, [authoring.authority, session]);
  return {
    ...runtime, recipe, snapshot, busyReason, compareActive, previewEntryId,
    canCompareFingers: Boolean(fingerPreview),
    setHandSide: (side) => {
      if (side !== runtime.handSide && authoring.authority.getSnapshot().previewCommandId?.startsWith(HAND_COMPARISON_PREFIX)) {
        cancelPreview();
      }
      runtime.setHandSide(side);
    },
    baselineRecipe: characterDocumentRecipe(originalDocument, runtime.handSide),
    history: {
      canUndo: authoring.snapshot.canUndo, canRedo: authoring.snapshot.canRedo,
      length: authoring.snapshot.historyLength, recentLabels: authoring.snapshot.recentLabels,
      redoLabel: authoring.snapshot.previewDocument ? null : authoring.snapshot.redoLabel,
    },
    plan: planEntry, commit: (entry, options) => execute(planEntry(entry, options), undefined, options?.gazeEdit, entry),
    preview: (entry) => execute(planEntry(entry), `shaper.preview/${entry.id}`, undefined, entry), cancelPreview,
    commitPreview: (entry, options) => {
      const current = authoring.authority.getSnapshot();
      const plan = planEntry(entry, options);
      if (authoring.authority.documentSession !== session) return { ok: false, plan, reason: "캐릭터 원고가 다시 열렸어요." };
      if (!current.previewDocument) return execute(plan, undefined, options?.gazeEdit, entry);
      if (busyReason || current.previewCommandId !== `shaper.preview/${entry.id}`) return { ok: false, plan, reason: busyReason ?? "다른 미리보기가 열려 있어요." };
      const handLockChanged = entry.apply.kind === "pose" && poseHandChoices.some(hand =>
        !hand.keep && Boolean(current.previewDocument?.pose.presetHands?.includes(hand.side)) !== !hand.blocked);
      if (options?.mirrorPose || options?.preserveColor || handLockChanged || entry.apply.kind === "hand-pose") {
        // 미리보기 도중 달라질 수 있는 수정키, 대상 손, 마디 잠금은 확정 시점의 원고에서 다시 계산한다.
        cancelPreview();
        return execute(plan, undefined, options?.gazeEdit, entry);
      }
      const receipt = authoring.authority.commitPreview(undefined, options?.gazeEdit);
      return { ok: receipt?.status === "applied" || receipt?.status === "noop", plan, reason: receipt?.reason ?? null };
    },
    clear: (slot) => { const plan = planCharacterSlotClear(slot, context()); return plan ? execute(plan) : null; },
    remove: (slot, entryId) => { const plan = planCharacterSlotRemove(slot, entryId, context()); return plan ? execute(plan) : null; },
    undo: () => { if (!busyReason && authoring.authority.documentSession === session) { if (authoring.authority.getSnapshot().previewDocument) cancelPreview(); else authoring.undo(); } },
    redo: () => { if (!busyReason && authoring.authority.documentSession === session) { if (authoring.authority.getSnapshot().previewDocument) cancelPreview(); else authoring.redo(); } },
    setCompareActive: (active, scope) => {
      const current = authoring.authority.getSnapshot();
      if (!active) { if (current.previewCommandId?.startsWith("shaper.compare/")) cancelPreview(); return; }
      if (busyReason || current.previewDocument || baseline.current?.session !== session || authoring.authority.documentSession !== session) return;
      if (scope === "hand") {
        if (!fingerPreview || current.document !== document || h.webcamActive || h.persistentIkReconciling) return;
        dispatchTarget({ ...document, pose: fingerPreview }, "손가락만 비교", `${HAND_COMPARISON_PREFIX}${++sequence.current}`);
        return;
      }
      dispatchTarget(baseline.current.document, "처음 상태 비교", `shaper.compare/${++sequence.current}`);
    },
    resetToBaseline: () => {
      if (busyReason || baseline.current?.session !== session || authoring.authority.documentSession !== session) return;
      authoring.cancelPreview();
      dispatchTarget(baseline.current.document, "처음 상태로 되돌리기", undefined, roleWardrobeEdit());
    },
    hairSettingsChanged,
    poseHands: {
      choices: poseHandChoices,
      toggle: side => {
        const current = authoring.authority.getSnapshot();
        const choice = poseHandChoices.find(hand => hand.side === side);
        if (busyReason || !choice || choice.blocked || current.document !== document
          || (current.previewCommandId && !current.previewCommandId.startsWith("shaper.preview/"))) return;
        if (current.previewDocument) cancelPreview();
        setRequests(choice.keep ? [...pending, { owner: precisionOwner, side, selection: handSelection(document, side) }]
          : pending.filter(item => item.side !== side));
      },
    },
    poseEditor: {
      percent: intensity?.percent ?? 100,
      available: Boolean(intensity?.available && !poseLocked),
      canTurn: Boolean(intensity?.canTurn && !poseLocked),
      pinned: intensity?.canTurn === false,
      commit: commitPoseEdit,
      takeMovedHand: intensity?.takeMovedHand,
      raiseHand: (side, label) => {
        const current = authoring.authority.getSnapshot();
        if (busyReason || current.previewDocument || current.document !== document || poseLocked || !intensity
          || h.status !== "ready" || h.vrmCreativeReadOnly || h.isCapturing || h.isSharingPose || h.isThumbnailCapturing || h.captureOperationRef?.current
          || h.webcamLoading || h.idleAnimation || h.jointHandleInteracting || h.isViewportHandIkDragging
          || h.vrmContextLost || h.turntable || h.texturePaintStrokeActive
          || h.jointIkTransactionRef?.current || h.pendingPersistentIkCommandRef?.current || h.viewportCameraInteractionLocked
          || (runtime.handSide !== "both" && runtime.handSide !== side)
          || (typeof h.activeModelId === "string" && h.activeModelId !== document.model.assetId)) return "locked";
        const hand = `${side}Hand` as const;
        if (h.ikConstraints?.some(pin => pin.effector === hand && pin.enabled)) return "locked";
        if (h.vrmPropItems?.some(item => item.bone === hand
          || (item.rig?.secondary?.enabled && item.rig.secondary.bone === hand))) return "held";
        try {
          const result = intensity.raiseHand(side);
          if (typeof result === "string") return result;
          const receipt = dispatchTarget({ ...document, pose: result.pose }, label, undefined, result.sessionEdit);
          return receipt.status === "applied" ? "applied" : "unavailable";
        } catch (error) {
          if (error instanceof Error) h.setJointHandleStatus?.(error.message);
          return "unavailable";
        }
      },
    },
    precisionEditor: {
      owner: precisionOwner,
      canContinue: !busyReason,
      start: (label) => busyReason ? null : startCharacterPrecisionGesture<CharacterShaperPrecisionStep>(
        authoring.authority, `shaper.precision/${++sequence.current}`, label,
        (base, step) => {
          if (step.kind === "pose-intensity" || step.kind === "pose-turn") {
            if (!intensity || poseLocked) return base;
            return intensity.adjust(base, step.kind === "pose-intensity" ? step.percent : step);
          }
          if (step.kind === "expression-weight") return editExpression(base, snapshot, runtime.profile.expressions, step);
          return planSteps(base, [step]);
        },
      ),
    },
    genreStarter: {
      matches: (starter) => matchesCharacterShaperPatch(snapshot.forgeFace, starter.face)
        && matchesCharacterShaperPatch(characterDocumentHair(document), starter.hair)
        && recipe.colors.skin === starter.skinHex
        && (!runtime.profile.irisTintable || recipe.colors.iris === starter.irisHex),
      apply: (starter, materialEdit) => {
        if (busyReason || authoring.authority.getSnapshot().previewDocument) return;
        const current = authoring.authority.getSnapshot().document;
        const target = planSteps(current, [{ kind: "forge-face", face: starter.face }, { kind: "forge-hair", hair: starter.hair }], {
          skin: starter.skinHex,
          ...(starter.hair.baseColor ? { hairBase: starter.hair.baseColor } : {}),
          ...(starter.hair.tipColor ? { hairTip: starter.hair.tipColor } : {}),
          ...(runtime.profile.irisTintable ? { iris: starter.irisHex } : {}),
        });
        dispatchTarget(target, `빠른 시작: ${starter.labelKo}`, undefined, materialEdit);
      },
    },
    roleLooks: {
      available: canApplyCharacterRoleLook(h, runtime.profile),
      accessoryIssue: look => characterRoleAccessoryPlacement(document, look).issue,
      matches: look => !h.wardrobeState?.[look.top.slot === "outer" ? "top" : "outer"]
        && matchesCharacterRoleLook(document, runtime.profile, snapshot, look),
      apply: (look, label) => {
        const current = authoring.authority.getSnapshot();
        if (busyReason || current.previewDocument || current.document !== document || h.vrmCreativeReadOnly
          || h.captureOperationRef?.current || (h.activeModelId && h.activeModelId !== document.model.assetId)) return false;
        try {
          if (!h.wardrobeState?.[look.top.slot === "outer" ? "top" : "outer"]
            && matchesCharacterRoleLook(document, runtime.profile, snapshot, look)) return true;
          const target = planCharacterRoleLook(document, runtime.profile, snapshot, h, look);
          const result = dispatchTarget(target, label, undefined, roleWardrobeEdit(look));
          return result.status === "applied" || result.status === "noop";
        } catch (error) {
          if (error instanceof Error) h.setJointHandleStatus?.(error.message);
          return false;
        }
      },
    },
    startBodyGesture: () => busyReason ? null : startCharacterPrecisionGesture(
      authoring.authority, `shaper.body/${++sequence.current}`, "체형 비율 조절", writeCharacterBody,
    ),
    commitBodyShape: (forge, label) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return;
      dispatchTarget(writeCharacterBody(authoring.authority.getSnapshot().document, forge), label);
    },
    commitFaceParams: (face, label) => precision([{ kind: "forge-face", face }], label),
    commitHeadMix: (steps, label) => steps.length > 0 && authoring.authority.getSnapshot().document === document
      && precision(steps, label),
    commitSemanticMorphs: (morphs, label) => precision([{ kind: "semantic-morph", morphs }], label),
    commitHairParams: (hair, label) => {
      // 원본 VRM은 팔레트의 기본색으로 염색한다. 끝 색은 조합에 이어 쓸 수 있게 같은 명령에 담는다.
      const { baseColor, tipColor, ...rest } = hair;
      const original = snapshot.hairStyle === "none" && !snapshot.hairReplaceOriginal && hair.style === undefined;
      const base = original && typeof baseColor === "string" ? normalizeCharacterHex(baseColor) : null;
      const tip = original && typeof tipColor === "string" ? normalizeCharacterHex(tipColor) : null;
      if (!base && !tip) return precision([{ kind: "forge-hair", hair }], label);
      precision(Object.keys(rest).length ? [{ kind: "forge-hair", hair: rest }] : [], label, {
        ...(base ? { hairBase: base } : {}), ...(tip ? { hairTip: tip } : {}),
      });
    },
    commitExpression: (edit, label) => {
      const current = authoring.authority.getSnapshot();
      if (busyReason || current.previewDocument) return;
      const target = editExpression(current.document, snapshot, runtime.profile.expressions, edit);
      if (target !== current.document) dispatchTarget(target, label);
    },
    commitColor: (target, color) => precision([], `색상: ${target}`, { [target]: color }),
    commitAccessory: (item, edit, label) => {
      const current = authoring.authority.getSnapshot();
      if (busyReason || current.previewDocument) return { ok: false, reason: busyReason ?? "미리보기를 적용하거나 취소해 주세요." };
      if (!canEditCharacterAccessories(h, runtime.profile.propsReady)) return { ok: false, reason: "이 모델에서는 액세서리를 편집할 수 없어요." };
      try {
        const { recipe } = current.document;
        const accessories = editCharacterAccessory(recipe.accessories, item, edit);
        const receipt = dispatchTarget({ ...current.document, recipe: { ...recipe, accessories } }, label);
        const ok = receipt.status === "applied" || receipt.status === "noop";
        return { ok, reason: ok ? null : receipt.reason };
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : "액세서리 변경을 적용하지 못했어요." };
      }
    },
    commitWardrobeLayer: (slot, change, label) => {
      const current = authoring.authority.getSnapshot();
      if (busyReason || current.previewDocument || current.document !== document || h.vrmCreativeReadOnly
        || h.captureOperationRef?.current || h.isCapturing || (h.activeModelId && h.activeModelId !== document.model.assetId)) {
        return { ok: false, reason: busyReason ?? "작업을 마친 뒤 현재 캐릭터에서 다시 선택해 주세요." };
      }
      try {
        const plan = planCharacterWardrobeChange(h.wardrobeState ?? {}, slot, change, snapshot.customColors);
        if (!plan) return { ok: true, reason: null };
        const target = planSteps(document, plan.steps, plan.colors);
        const garments = projectCharacterGarmentLook(plan.layers, h.costumeState, snapshot.customColors);
        const { garments: _previous, ...look } = target.look;
        const result = dispatchTarget({ ...target, look: garments ? { ...look, garments } : look }, label, undefined,
          roleWardrobeEdit({ layers: plan.layers }));
        const ok = result.status === "applied" || result.status === "noop";
        return { ok, reason: ok ? null : result.reason };
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : "옷을 바꾸지 못했어요." };
      }
    },
    commitGarmentLook: (garments, label) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return { ok: false, reason: busyReason ?? "미리보기를 적용하거나 취소해 주세요." };
      const current = authoring.authority.getSnapshot().document;
      const { garments: _previous, ...look } = current.look;
      const receipt = dispatchTarget({ ...current, look: garments ? { ...look, garments } : look }, label);
      return { ok: receipt.status === "applied" || receipt.status === "noop", reason: receipt.status === "applied" || receipt.status === "noop" ? null : receipt.reason };
    },
    // G10: 눈 하이라이트는 호스트를 거치지 않는다(오버레이가 문서를 읽는다). 문서 명령 한 단계로 확정한다.
    commitEyeHighlight: (eyeHighlight, label) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return { ok: false, reason: busyReason ?? "미리보기를 적용하거나 취소해 주세요." };
      const current = authoring.authority.getSnapshot().document;
      const receipt = dispatchTarget({ ...current, look: { ...current.look, eyeHighlight } }, label);
      return { ok: receipt.status === "applied" || receipt.status === "noop", reason: receipt.status === "applied" || receipt.status === "noop" ? null : receipt.reason };
    },
    applyGradeRecommend: (image) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return { ok: false, reason: busyReason ?? "미리보기를 적용하거나 취소해 주세요." };
      const current = authoring.authority.getSnapshot().document;
      const suggestion = planShaperGradeRecommend(image, shaperCharacterFromRecipe(characterDocumentRecipe(current, runtime.handSide)));
      if (!suggestion.ok) return suggestion;
      let target = current;
      for (const id of suggestion.entryIds) {
        const entry = findCharacterSlotEntry(id);
        if (!entry) continue;
        const prepared = planCharacterSlotApply(entry, runtime.profile, { snapshot: characterDocumentSnapshot(target, runtime.profile, runtime.handSide), handSide: runtime.handSide });
        if (prepared.availability.status === "unavailable") return { ok: false, reason: prepared.availability.reason };
        target = planSteps(target, prepared.steps);
      }
      const receipt = dispatchTarget(target, suggestion.label);
      return { ok: receipt.status === "applied" || receipt.status === "noop", reason: receipt.reason };
    },
    commitEntries: (entries, label) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return { ok: false, applied: [], skipped: [], reason: busyReason ?? "미리보기를 적용하거나 취소해 주세요." };
      try {
        let target = authoring.authority.getSnapshot().document;
        const applied: string[] = [];
        const skipped: { entryId: string; reason: string | null }[] = [];
        for (const entry of entries) {
          const prepared = planCharacterSlotApply(entry, runtime.profile, { snapshot: characterDocumentSnapshot(target, runtime.profile, runtime.handSide), handSide: runtime.handSide });
          if (prepared.availability.status === "unavailable") { skipped.push({ entryId: entry.id, reason: prepared.availability.reason }); continue; }
          target = planSteps(target, prepared.steps);
          applied.push(entry.id);
        }
        if (applied.length === 0) return { ok: false, applied, skipped, reason: skipped[0]?.reason ?? null };
        const receipt = dispatchTarget(target, label);
        const ok = receipt.status === "applied" || receipt.status === "noop";
        return { ok, applied: ok ? applied : [], skipped, reason: ok ? null : receipt.reason };
      } catch (error) { return { ok: false, applied: [], skipped: [], reason: error instanceof Error ? error.message : "캐릭터 명령을 계산하지 못했어요." }; }
    },
    mirrorGradePose: () => commitPoseEdit("mirror-all", "포즈 좌우 반전"),
    mirrorGradePoseArms: () => commitPoseEdit("mirror-arms", "팔만 반전"),
    exportGradeSession: () => serializeShaperSession(shaperCharacterFromRecipe(characterDocumentRecipe(authoring.authority.getSnapshot().document, runtime.handSide))),
    importGradeSession: (raw) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return false;
      try {
        const saved = restoreShaperSession(raw);
        let target = authoring.authority.getSnapshot().document;
        for (const id of [saved.face, saved.hair, saved.clothes]) {
          const entry = findCharacterSlotEntry(id);
          if (!entry) throw new Error("세션의 파츠를 찾을 수 없어요.");
          const prepared = planCharacterSlotApply(entry, runtime.profile, { snapshot: characterDocumentSnapshot(target, runtime.profile, runtime.handSide), handSide: runtime.handSide });
          if (prepared.availability.status === "unavailable") return false;
          target = planSteps(target, prepared.steps);
        }
        const receipt = dispatchTarget(target, "캐릭터 세션 복원");
        return receipt.status === "applied" || receipt.status === "noop";
      } catch { return false; }
    },
    commitPreset: (preset, _document, options) => {
      if (busyReason || authoring.authority.getSnapshot().previewDocument) return { ok: false, reason: busyReason ?? "미리보기를 적용하거나 취소해 주세요." };
      try {
        const current = authoring.authority.getSnapshot().document;
        const prepared = planCharacterPresetApplication(characterDocumentCompatibilityView(current), preset, runtime.profile, context());
        const planned = planSteps(current, prepared.steps, prepared.colors, prepared.expression);
        // G12: 프리셋 펜선은 같은 문서 명령에 실어 실행 취소 한 단계로 묶는다.
        const target = options?.ink ? { ...planned, surfaceInk: options.ink.next } : planned;
        const receipt = dispatchTarget(target, `프리셋: ${preset.name}`);
        return { ok: receipt.status === "applied" || receipt.status === "noop", reason: receipt.status === "applied" || receipt.status === "noop" ? null : receipt.reason };
      } catch (error) { return { ok: false, reason: error instanceof Error ? error.message : "프리셋을 계산하지 못했어요." }; }
    },
  };
}
