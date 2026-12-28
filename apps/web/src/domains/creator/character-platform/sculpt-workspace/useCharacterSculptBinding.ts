/**
 * V3에서는 상위 문서가 편집 원본과 이력을 소유하고 이 훅은 호스트에 결과만 반영한다.
 * 독립 호스트는 한 번의 적용에서 Forge 수정을 합치고 이전 값 전체를 한 단계로 기록한다.
 * 입 모양의 표정 하한은 활성 표정 ID를 바꾸지 않으며 재질을 다시 칠한 뒤에는 홍채 색을 복원한다.
 */

import { mergeAvatarForgeHair } from "../../vrm/studio-vrm-hair-sections";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EXPRESSION_PRESETS } from "../../studio-pose-presets";
import { applyAvatarForgeBodyPreset, createAvatarForgeState, sanitizeAvatarForgeState, setAvatarForgeSemanticFaceMorph } from "../../vrm/studio-vrm-avatar-forge";
import { STUDIO_VRM_PROPORTION_PRESETS } from "../../vrm/studio-vrm-proportion-core";
import { paintedVrmPropOriginalId } from "../../vrm/studio-vrm-props";
import { applyCharacterPropAdd, commitHostAccessory, validateCharacterAccessorySteps } from "./character-accessory-settings";
import { applyWardrobeItemSelection, applyWardrobeSet, createWardrobeEquip, selectableWardrobeSetById } from "../../vrm/studio-vrm-wardrobe";

import {
  characterHairSectionTints, planCharacterSlotApply, planCharacterSlotClear, planCharacterSlotRemove,
  planCharacterSlotSelection, type CharacterSlotPlanContext,
} from "./character-sculpt-apply-plan";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE, createCharacterCapabilityProfile, evaluateCharacterSlotEntry } from "./character-sculpt-capability";
import { CHARACTER_SLOT_CATALOG, findCharacterSlotEntry } from "./character-sculpt-catalog";
import { resolveHairCommitPatch, syncHostCostumeVisibilityForWardrobe } from "./character-sculpt-custom-quality";
import { characterPresetWornSlots, planCharacterPresetApplication } from "./character-sculpt-preset-plan";
import { applyMirroredHostPreset } from "./character-pose-mirror";
import { applyCharacterIrisTint } from "./character-sculpt-iris-tint";
import { createEmptyCharacterRecipe, deriveCharacterRecipe } from "./character-sculpt-recipe";
import {
  planShaperGradeMirror, planShaperGradePoseFromImage, planShaperGradePosePreset, planShaperGradeRecommend,
  restoreShaperSession, serializeShaperSession, shaperCharacterFromRecipe,
} from "./character-sculpt-grade-bridge";
import { linkCharacterPresetInkHistory, useCharacterShaperHistory } from "./useCharacterSculptHistory";
import { useCharacterEyeHighlightSession } from "./character-eye-highlight-session";
import { CHARACTER_SHAPER_COLOR_LABELS as COLOR_LABELS, CHARACTER_SHAPER_EMPTY_SNAPSHOT as EMPTY_SNAPSHOT } from "./character-binding-defaults";

import type { ShaperCharacter, ShaperImage } from "./character-sculpt-grade";

import type {
  CharacterApplyPlan,
  CharacterApplyStep,
  CharacterCapabilityProfile,
  CharacterHandPoseType,
  CharacterHandSide,
  CharacterHostSnapshot,
  CharacterRecipe,
  CharacterSemanticMorphBundle,
  CharacterSlotAvailability,
  CharacterSlotEntry,
  CharacterSlotKind,
} from "./character-sculpt-contract";
import type {
  CharacterShaperBinding,
  CharacterShaperCommitResult,
  CharacterSlotCommitOptions,
} from "./character-sculpt-ui-contract";
import type {
  AvatarForgeHairParams,
  AvatarForgeSemanticFaceMorphId,
  AvatarForgeState,
} from "../../vrm/studio-vrm-avatar-forge";
import type { CostumeSlot } from "../../vrm/studio-vrm-costume";
import type { PropInstance } from "../../vrm/studio-vrm-props";
import type { WardrobeEquip, WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";
import { readStudioVrmPoserShaperSurface, type StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { VRM } from "@pixiv/three-vrm";
import { frozenStatus6Text } from "../../status-i18n/studio-runtime-ops-status-i18n";
import { shaperPreviewLockReason } from "../../status-i18n/studio-lock-reason-i18n";

/* -------------------------------------------------------------------------- */
/* Raw host state — what one undo step restores                               */
/* -------------------------------------------------------------------------- */

interface CharacterCostumeState {
  readonly hidden: readonly string[];
  readonly recolor: Readonly<Record<string, string>>;
}

/**
 * Everything one Shaper step can move. Poses keep their raw bone maps (not only the preset id) so
 * undoing a pose card also restores finger curls and the Y offset that preset changed.
 */
export interface CharacterShaperHostState {
  readonly forge: AvatarForgeState | null;
  readonly wardrobe: WardrobeState;
  readonly props: readonly PropInstance[];
  readonly selectedPropUid: string | null;
  readonly costume: CharacterCostumeState | null;
  readonly customColors: Readonly<Record<string, string>>;
  readonly activePoseId: string;
  readonly customBones: Readonly<Record<string, unknown>>;
  readonly customYOffset: number;
  readonly poseTranslations: StudioVrmPoserHost["poseTranslations"];
  readonly fingerEdits: Readonly<Record<string, unknown>>;
  readonly activeExpressionId: string;
  readonly expressionWeights: Readonly<Record<string, number>>;
  readonly bodyRotation: number;
  /** Session values the binding owns; they belong to the same undo step as the host writes. */
  readonly irisColor: string | null;
  readonly handSide: CharacterHandSide;
  readonly lastHandPoseType: CharacterHandPoseType | null;
  readonly handPoseTypes?: CharacterHostSnapshot["handPoseTypes"];
}

interface CharacterShaperSession {
  readonly irisColor: string | null;
  readonly handSide: CharacterHandSide;
  readonly lastHandPoseType: CharacterHandPoseType | null;
  readonly handPoseTypes?: CharacterHostSnapshot["handPoseTypes"];
}

interface CharacterShaperPreviewState extends CharacterSlotPlanContext {
  readonly modelId: string | null;
  readonly entryId: string;
  readonly plan: CharacterApplyPlan;
  readonly before: CharacterShaperHostState;
  readonly recipe: CharacterRecipe;
}

const HAND_SIDES: readonly CharacterHandSide[] = ["left", "right", "both"];
const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

function readString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readRecord<T>(value: unknown): Readonly<Record<string, T>> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Readonly<Record<string, T>>)
    : {};
}

function readProps(value: unknown): readonly PropInstance[] {
  return Array.isArray(value) ? (value as readonly PropInstance[]) : [];
}

function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return HEX_COLOR.test(trimmed) ? trimmed : null;
}

function forgeOfHost(host: StudioVrmPoserHost): AvatarForgeState {
  const raw = host.avatarForgeState as AvatarForgeState | null | undefined;
  return raw ? sanitizeAvatarForgeState(raw) : createAvatarForgeState();
}

/* -------------------------------------------------------------------------- */
/* Snapshot                                                                    */
/* -------------------------------------------------------------------------- */

interface SnapshotInput {
  readonly forge: AvatarForgeState;
  readonly wardrobe: WardrobeState;
  readonly props: readonly PropInstance[];
  readonly customColors: Readonly<Record<string, string>>;
  readonly activePoseId: string | null;
  readonly activeExpressionId: string | null;
  readonly expressionWeights: Readonly<Record<string, number>>;
  readonly session: CharacterShaperSession;
}

function deriveSnapshot(input: SnapshotInput): CharacterHostSnapshot {
  const { forge, session } = input;
  const wardrobe: Partial<Record<WardrobeSlot, { readonly itemId: string; readonly color: string }>> = {};
  for (const [slot, equip] of Object.entries(input.wardrobe)) {
    if (!equip || typeof equip.itemId !== "string") continue;
    wardrobe[slot as WardrobeSlot] = { itemId: equip.itemId, color: equip.color };
  }
  return {
    forgeFace: forge.face,
    semanticMorphs: (forge.semanticFaceMorphs ?? {}) as CharacterSemanticMorphBundle,
    hairStyle: forge.hair.style,
    hairBangStyle: forge.hair.bangStyle,
    hairReplaceOriginal: forge.hair.replaceOriginal,
    hairBaseColor: forge.hair.baseColor,
    hairTipColor: forge.hair.tipColor,
    hairSectionTints: characterHairSectionTints(forge.hair),
    proportionPresetId: forge.proportions.presetId ?? null,
    bodyPresetId: forge.bodyPresetId ?? "balanced",
    wardrobe,
    propIds: input.props.map((prop) => paintedVrmPropOriginalId(prop.propId)),
    activePoseId: input.activePoseId,
    activeExpressionId: input.activeExpressionId,
    expressionWeights: input.expressionWeights,
    customColors: input.customColors,
    irisColor: session.irisColor,
    handSide: session.handSide,
    lastHandPoseType: session.lastHandPoseType,
    handPoseTypes: session.handPoseTypes,
  };
}

/* -------------------------------------------------------------------------- */
/* Busy guard                                                                  */
/* -------------------------------------------------------------------------- */

/** Non-null while the host cannot accept a mutation; the string is shown to the creator as-is. */
export function characterShaperBusyReason(h: StudioVrmPoserHost): string | null {
  if (h.isCapturing === true) return frozenStatus6Text("studio.frozenStatus6.shaper.capturing", "캡처가 끝난 뒤에 다시 적용할 수 있어요.");
  if (h.isThumbnailCapturing === true) return frozenStatus6Text("studio.frozenStatus6.shaper.thumbnailing", "썸네일을 만드는 중이에요. 잠시 뒤 다시 시도해 주세요.");
  if (h.isSharingPose === true) return frozenStatus6Text("studio.frozenStatus6.shaper.sharingPose", "포즈를 공유하는 중이에요. 끝나면 다시 적용할 수 있어요.");
  if (h.broadcastPreviewActive === true) return frozenStatus6Text("studio.frozenStatus6.shaper.broadcastPreview", "방송 미리보기를 끄면 다시 적용할 수 있어요.");
  if (h.proportionRigStatus === "applying") return frozenStatus6Text("studio.frozenStatus6.shaper.rigApplying", "체형 리그를 적용하는 중이에요.");
  if (h.proportionRigStatus === "reload-required") return readString(h.proportionRigMessage) ?? frozenStatus6Text("studio.frozenStatus6.shaper.rigReloadRequired", "체형 리그를 다시 불러와야 해요.");
  if (h.status === "loading") return frozenStatus6Text("studio.frozenStatus6.shaper.characterLoading", "VRM 캐릭터를 불러오는 중이에요.");
  if (h.status === "error") {
    return frozenStatus6Text("studio.frozenStatus6.shaper.characterLoadFailed", "VRM 캐릭터를 불러오지 못했어요. 모델 상태를 확인한 뒤 다시 시도해 주세요.");
  }
  if (h.status !== "ready") return frozenStatus6Text("studio.frozenStatus6.shaper.characterNotLoaded", "VRM 캐릭터를 먼저 불러오세요.");
  // 위의 구체적인 사유들이 지금의 워드로브 잠금 조건과 같지만, 그건 우연이다. 잠금의 authority는
  // 호스트가 들고 있으므로 마지막에 그 값 자체를 확인한다 — 호스트가 잠금 조건을 하나 더 늘렸을 때
  // 셰이퍼만 조용히 옷을 갈아입히는 일이 없어야 한다.
  if (h.wardrobeInteractionLocked === true) return frozenStatus6Text("studio.frozenStatus6.shaper.wardrobeLocked", "지금은 옷을 바꿀 수 없어요. 잠시 뒤 다시 시도해 주세요.");
  return null;
}

/* -------------------------------------------------------------------------- */
/* Binding                                                                     */
/* -------------------------------------------------------------------------- */

export interface CharacterShaperBindingOptions {
  /** 편집 명령·history를 상위 V3 authority가 소유하는 호스트 재생 모드. */
  readonly runtimeOnly?: boolean;
}

export interface CharacterShaperRuntimeBinding extends CharacterShaperBinding {
  /** 검증한 문서 명령을 재생한다. 사용자 busy/preview gate와 snapshot history는 통과하지 않는다. */
  replay(
    steps: readonly CharacterApplyStep[],
    colors?: Partial<CharacterRecipe["colors"]>,
    expression?: {
      readonly activeEntryId: string | null;
      readonly weights: Readonly<Record<string, number>>;
    },
  ): { readonly ok: boolean; readonly reason: string | null };
}

export function useCharacterShaperBinding(
  h: StudioVrmPoserHost,
  { runtimeOnly = false }: CharacterShaperBindingOptions = {},
): CharacterShaperRuntimeBinding {
  const hostRef = useRef(h);
  const [session, setSession] = useState<CharacterShaperSession>({
    irisColor: null,
    handSide: "both",
    lastHandPoseType: null,
  });
  const sessionRef = useRef(session);
  const previewRef = useRef<CharacterShaperPreviewState | null>(null);
  const [previewEntryId, setPreviewEntryId] = useState<string | null>(null);
  const updateSession = useCallback((
    update: CharacterShaperSession | ((current: CharacterShaperSession) => CharacterShaperSession),
  ) => {
    const next = typeof update === "function" ? update(sessionRef.current) : update;
    sessionRef.current = next;
    setSession(next);
  }, []);
  const history = useCharacterShaperHistory<CharacterShaperHostState>({ enabled: !runtimeOnly });
  const resetHistory = history.reset;
  const pushHistory = history.push;

  const busyReason = characterShaperBusyReason(h);
  const busyRef = useRef(busyReason);

  // `useStudioVrmPoserState` rebuilds `h` every render, so callbacks read `hostRef` kept current here.
  useEffect(() => {
    hostRef.current = h;
    sessionRef.current = session;
    busyRef.current = busyReason;
  });

  const status = (readString(h.status) ?? "empty") as CharacterCapabilityProfile["status"];
  const vrm = (h.vrm ?? null) as VRM | null;
  const modelId = readString(h.activeModelId);
  const modelName = readString(h.displayModelName) ?? readString(h.modelName) ?? "";
  const wardrobeMetricsReady = Boolean(h.wardrobeMetrics);
  const originalHairMeshCount = typeof h.detectedOriginalHairCount === "number" ? h.detectedOriginalHairCount : 0;
  const surfacePaintReady = readString(h.texturePaintDisabledReason) === null;

  const profile = useMemo<CharacterCapabilityProfile>(() => {
    if (!vrm || status !== "ready") {
      return { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, status, modelId, modelName };
    }
    return createCharacterCapabilityProfile({
      vrm,
      status,
      modelId,
      modelName,
      wardrobeMetricsReady,
      originalHairMeshCount,
      surfacePaintReady,
    });
  }, [vrm, status, modelId, modelName, wardrobeMetricsReady, originalHairMeshCount, surfacePaintReady]);

  const rawForge = h.avatarForgeState as AvatarForgeState | null | undefined;
  const forge = useMemo(() => (rawForge ? sanitizeAvatarForgeState(rawForge) : createAvatarForgeState()), [rawForge]);
  const wardrobe = readRecord<WardrobeEquip>(h.wardrobeState) as WardrobeState;
  const props = readProps(h.vrmPropItems);
  const customColors = readRecord<string>(h.customColors);
  const activePoseId = readString(h.activePoseId);
  const activeExpressionId = readString(h.activeExpressionId);
  const expressionWeights = readRecord<number>(h.expressionWeights);

  const derivedSnapshot = useMemo<CharacterHostSnapshot>(
    () => (status === "ready"
      ? deriveSnapshot({
          forge,
          wardrobe,
          props,
          customColors,
          activePoseId,
          activeExpressionId,
          expressionWeights,
          session,
        })
      : { ...EMPTY_SNAPSHOT, handSide: session.handSide }),
    [status, forge, wardrobe, props, customColors, activePoseId, activeExpressionId, expressionWeights, session],
  );

  const derivedRecipe = useMemo(
    () => (status === "ready" ? deriveCharacterRecipe(derivedSnapshot, CHARACTER_SLOT_CATALOG) : createEmptyCharacterRecipe()),
    [status, derivedSnapshot],
  );
  const activePreview = previewRef.current?.modelId === modelId ? previewRef.current : null;
  const eyeHighlight = useCharacterEyeHighlightSession({ modelId, busyRef, snapshot: activePreview?.snapshot ?? derivedSnapshot,
    record: (label, link) => pushHistory(label, captureHostState(), link) }); // G10: 스냅숏 밖 세션 값 — 확정 한 번이 기록 한 단계
  const snapshot = eyeHighlight.snapshot;
  const recipe = activePreview?.recipe ?? derivedRecipe;

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || preview.modelId === modelId) return;
    previewRef.current = null;
    setPreviewEntryId(null);
  }, [modelId]);

  /* ---------------------------------------------------------------------- */
  /* Raw host state capture / restore                                        */
  /* ---------------------------------------------------------------------- */

  const captureHostState = useCallback((): CharacterShaperHostState => {
    const host = hostRef.current;
    const current = sessionRef.current;
    const costume = (host.costumeState ?? null) as CharacterCostumeState | null;
    return {
      forge: host.avatarForgeState ? sanitizeAvatarForgeState(host.avatarForgeState as AvatarForgeState) : null,
      wardrobe: { ...(readRecord<WardrobeEquip>(host.wardrobeState) as WardrobeState) },
      props: [...readProps(host.vrmPropItems)],
      selectedPropUid: readString(host.selectedVrmPropUid),
      costume: costume ? { hidden: [...costume.hidden], recolor: { ...costume.recolor } } : null,
      customColors: { ...readRecord<string>(host.customColors) },
      activePoseId: typeof host.activePoseId === "string" ? host.activePoseId : "",
      customBones: { ...readRecord<unknown>(host.customBones) },
      customYOffset: typeof host.customYOffset === "number" ? host.customYOffset : 0,
      poseTranslations: host.poseTranslations,
      fingerEdits: { ...readRecord<unknown>(host.fingerEdits) },
      activeExpressionId: typeof host.activeExpressionId === "string" ? host.activeExpressionId : "neutral",
      expressionWeights: { ...readRecord<number>(host.expressionWeights) },
      bodyRotation: typeof host.bodyRotation === "number" ? host.bodyRotation : 0,
      irisColor: current.irisColor,
      handSide: current.handSide,
      lastHandPoseType: current.lastHandPoseType,
      handPoseTypes: current.handPoseTypes,
    };
  }, []);

  const restoreHostState = useCallback((state: CharacterShaperHostState) => {
    const host = hostRef.current;
    // Proportions must travel through the forge handler so the rig runtime re-applies them.
    if (state.forge) host.handleAvatarForgeChange?.(state.forge);
    host.setWardrobeState?.({ ...state.wardrobe });
    host.setVrmPropItems?.([...state.props]);
    host.setSelectedVrmPropUid?.(state.selectedPropUid);
    if (state.costume) {
      host.updateCostume?.({ hidden: [...state.costume.hidden], recolor: { ...state.costume.recolor } });
    }
    host.setCustomColors?.({ ...state.customColors });
    host.setActivePoseId?.(state.activePoseId);
    host.setCustomBones?.({ ...state.customBones });
    host.setCustomYOffset?.(state.customYOffset);
    if (state.poseTranslations !== undefined) host.setPoseTranslations?.(state.poseTranslations);
    host.setFingerEdits?.({ ...state.fingerEdits });
    host.setActiveExpressionId?.(state.activeExpressionId);
    host.setExpressionWeights?.({ ...state.expressionWeights });
    host.setBodyRotation?.(state.bodyRotation);
    updateSession({
      irisColor: state.irisColor,
      handSide: state.handSide,
      lastHandPoseType: state.lastHandPoseType,
      handPoseTypes: state.handPoseTypes,
    });
  }, [updateSession]);

  /* ---------------------------------------------------------------------- */
  /* Baseline (hold-to-compare · 처음 상태로)                                 */
  /* ---------------------------------------------------------------------- */

  const baselineRef = useRef<CharacterShaperHostState | null>(null);
  const baselineModelRef = useRef<string | null>(null);
  const compareStashRef = useRef<CharacterShaperHostState | null>(null);
  const [baselineRecipe, setBaselineRecipe] = useState<CharacterRecipe>(createEmptyCharacterRecipe);
  const [compareActive, setCompareActiveState] = useState(false);

  useEffect(() => {
    if (status !== "ready") return;
    // One baseline per model: the guard makes re-running on a recipe change a no-op.
    if (baselineRef.current !== null && baselineModelRef.current === modelId) return;
    // Clear the departed model's session values before capturing either baseline. Reset and
    // compare must restore the same clean session that the new model initially displays.
    const baselineSession: CharacterShaperSession = {
      ...sessionRef.current,
      irisColor: null,
      lastHandPoseType: null,
      handPoseTypes: undefined,
    };
    if (runtimeOnly) {
      if (baselineModelRef.current === modelId) return;
      baselineModelRef.current = modelId;
      baselineRef.current = null;
      compareStashRef.current = null;
      updateSession(baselineSession);
      return;
    }
    baselineModelRef.current = modelId;
    baselineRef.current = { ...captureHostState(), ...baselineSession };
    compareStashRef.current = null;
    setBaselineRecipe(deriveCharacterRecipe({ ...derivedSnapshot, ...baselineSession }, CHARACTER_SLOT_CATALOG));
    setCompareActiveState(false);
    resetHistory();
    updateSession(baselineSession);
  }, [status, modelId, derivedSnapshot, captureHostState, resetHistory, runtimeOnly, updateSession]);

  /* ---------------------------------------------------------------------- */
  /* Iris tint — re-applied whenever the host repaints custom colours         */
  /* ---------------------------------------------------------------------- */

  const irisColor = session.irisColor;
  useEffect(() => {
    if (!vrm) return;
    applyCharacterIrisTint(vrm, irisColor);
    if (typeof requestAnimationFrame !== "function") return;
    // `applyVrmCustomColors` schedules a repair pass on the next frame; land after it.
    const frame = requestAnimationFrame(() => applyCharacterIrisTint(vrm, irisColor));
    return () => cancelAnimationFrame(frame);
  }, [vrm, irisColor, customColors]);

  /* ---------------------------------------------------------------------- */
  /* Step execution                                                          */
  /* ---------------------------------------------------------------------- */

  const gradeCharacterRef = useRef<ShaperCharacter>(shaperCharacterFromRecipe(recipe));
  useEffect(() => {
    gradeCharacterRef.current = shaperCharacterFromRecipe(recipe, gradeCharacterRef.current.pose);
  }, [recipe]);

  const runSteps = useCallback((steps: readonly CharacterApplyStep[], colorChanges: Partial<CharacterRecipe["colors"]> = {}, runtimeReplay = false) => {
    const host = hostRef.current;
    validateCharacterAccessorySteps(steps, readProps(host.vrmPropItems));
    let wardrobeDraft = readRecord<WardrobeEquip>(host.wardrobeState) as WardrobeState;
    let wardrobeChanged = false;
    const changedWardrobeSlots: WardrobeSlot[] = [];
    let explicitCostumeVisibility = false;
    let mergedForge: AvatarForgeState | null = null;
    const forgeDraft = (): AvatarForgeState => {
      mergedForge ??= forgeOfHost(host);
      return mergedForge;
    };
    let nextIris: string | null | undefined;
    let nextHandPose: CharacterHandPoseType | undefined;
    const updatedHands: Partial<Record<"left" | "right", CharacterHandPoseType>> = {};
    for (const step of steps) {
      switch (step.kind) {
        case "forge-face": {
          const base = forgeDraft();
          mergedForge = sanitizeAvatarForgeState({
            ...base,
            presetId: undefined,
            face: { ...base.face, ...step.face },
          });
          break;
        }
        case "semantic-morph": {
          let base = forgeDraft();
          for (const [id, value] of Object.entries(step.morphs)) {
            if (typeof value !== "number") continue;
            base = setAvatarForgeSemanticFaceMorph(base, id as AvatarForgeSemanticFaceMorphId, value);
          }
          mergedForge = base;
          break;
        }
        case "forge-hair": {
          const base = forgeDraft();
          const hair = step.restore ? step.hair : mergeAvatarForgeHair(base.hair, resolveHairCommitPatch(step.hair, base.hair));
          mergedForge = sanitizeAvatarForgeState({ ...base, presetId: undefined, hair });
          break;
        }
        case "proportion": {
          const base = step.bodyPresetId ? applyAvatarForgeBodyPreset(forgeDraft(), step.bodyPresetId) : forgeDraft();
          const preset = STUDIO_VRM_PROPORTION_PRESETS.find((item) => item.id === step.presetId);
          mergedForge = preset
            ? sanitizeAvatarForgeState({ ...base, presetId: undefined, proportions: { ...preset.proportions, bodyShape: base.proportions.bodyShape } })
            : base;
          break;
        }
        case "iris-color":
          nextIris = step.color;
          break;
        case "expression-floor": {
          // Trap: `updateExpressionWeight` recomputes `activeExpressionId` from the weights, which
          // would drop the creator's 표정 selection. Write the weights and leave the id alone.
          const merged: Record<string, number> = { ...readRecord<number>(host.expressionWeights) };
          for (const [name, value] of Object.entries(step.weights)) {
            merged[name] = Math.max(merged[name] ?? 0, value);
          }
          host.setExpressionWeights?.(merged);
          break;
        }
        case "wardrobe-equip": {
          wardrobeDraft = applyWardrobeItemSelection(wardrobeDraft, step.slot, step.itemId);
          const equip = wardrobeDraft[step.slot];
          if (equip && step.color) wardrobeDraft = { ...wardrobeDraft, [step.slot]: { ...equip, color: step.color } };
          wardrobeChanged = true;
          changedWardrobeSlots.push(step.slot);
          if (!runtimeReplay) {
            host.equipWardrobeItem?.(step.slot, step.itemId);
            if (step.itemId !== null && step.color) host.updateWardrobeEquip?.(step.slot, { color: step.color });
          }
          break;
        }
        case "wardrobe-set": {
          const set = selectableWardrobeSetById(step.setId);
          if (!set) throw new Error("옷 세트를 찾을 수 없어요.");
          wardrobeDraft = applyWardrobeSet(set);
          wardrobeChanged = true;
          changedWardrobeSlots.push("top", "outer", "bottom", "shoes");
          if (!runtimeReplay) host.equipWardrobeSetById?.(step.setId);
          break;
        }
        case "costume-visibility": {
          explicitCostumeVisibility = true;
          const costume = (host.costumeState ?? null) as CharacterCostumeState | null;
          if (!costume || runtimeReplay) break; // 원고 재생 시 겹치는 옷은 렌더러가 가리고 수동 숨김은 그대로 둔다.
          const meshes = Array.isArray(host.costumeMeshes)
            ? (host.costumeMeshes as readonly { readonly key: string; readonly slot: CostumeSlot }[])
            : [];
          const affected = new Set(meshes.filter((mesh) => step.slots.includes(mesh.slot)).map((mesh) => mesh.key));
          const hidden = step.visible
            ? costume.hidden.filter((key) => !affected.has(key))
            : [...new Set([...costume.hidden, ...affected])];
          host.updateCostume?.({ hidden, recolor: { ...costume.recolor } });
          break;
        }
        case "prop-add":
          applyCharacterPropAdd(host, step);
          break;
        case "prop-remove":
          for (const item of readProps(host.vrmPropItems)) {
            if (paintedVrmPropOriginalId(item.propId) === step.propId) host.removeVrmProp?.(item.uid);
          }
          break;
        case "expression-preset": {
          const preset = EXPRESSION_PRESETS.find((item) => item.id === step.presetId);
          if (preset && runtimeReplay) {
            host.setActiveExpressionId(`preset:${preset.id}`);
            host.setExpressionWeights({ ...preset.weights });
          } else if (preset) host.handleExpressionPresetSelect?.(preset);
          break;
        }
        case "pose-preset":
          if (runtimeReplay) throw new Error("포즈 원본은 Pose V3 문서 실행기로 재생해야 해요.");
          host.handlePoseSelect?.(step.presetId);
          // Keep the grade twin aligned with shelf pose commits (bridge was unused).
          gradeCharacterRef.current = planShaperGradePosePreset(
            gradeCharacterRef.current,
            step.presetId,
          ).character;
          break;
        case "hand-pose": {
          const applyHand = readStudioVrmPoserShaperSurface(host).applyHandPosePreset;
          // Do not record a hand-pose apply when the host cannot actually change fingers.
          if (typeof applyHand !== "function") break;
          const sides: readonly ("left" | "right")[] = step.side === "both" ? ["left", "right"] : [step.side];
          for (const side of sides) {
            applyHand(side, step.poseType);
            updatedHands[side] = step.poseType;
          }
          nextHandPose = step.poseType;
          break;
        }
        default:
          break;
      }
    }

    const colors = { ...readRecord<string>(host.customColors) };
    const worn = characterPresetWornSlots(steps, readRecord<WardrobeEquip>(host.wardrobeState) as WardrobeState);
    let customColorsChanged = false;
    let colorChanged = false;
    const setCustom = (key: string, hex: string | null) => {
      if (hex) colors[key] = hex;
      else delete colors[key];
      customColorsChanged = true;
      colorChanged = true;
    };
    const garment = (slots: readonly WardrobeSlot[], fallback: string | null, hex: string | null) => {
      const equipped = slots.find((slot) => worn.has(slot));
      const item = equipped ? wardrobeDraft[equipped] : undefined;
      if (equipped && item) {
        const color = hex ?? createWardrobeEquip(item.itemId)?.color;
        if (!color) return;
        wardrobeDraft = { ...wardrobeDraft, [equipped]: { ...item, color } };
        wardrobeChanged = true;
        if (!runtimeReplay) host.updateWardrobeEquip?.(equipped, { color });
        colorChanged = true;
      } else if (fallback) setCustom(fallback, hex);
    };
    for (const [target, color] of Object.entries(colorChanges)) {
      const hex = normalizeHex(color);
      switch (target) {
        case "iris": nextIris = hex; colorChanged = true; break;
        case "skin": setCustom("body", hex); break;
        case "hairBase":
          if ((mergedForge ?? forgeOfHost(host)).hair.style !== "none" && hex) {
            const base = forgeDraft();
            mergedForge = sanitizeAvatarForgeState({ ...base, presetId: undefined, hair: { ...base.hair, baseColor: hex } });
            colorChanged = true;
          } else setCustom("hair", hex);
          break;
        case "hairTip":
          if (hex) {
            const base = forgeDraft();
            mergedForge = sanitizeAvatarForgeState({ ...base, presetId: undefined, hair: { ...base.hair, tipColor: hex } });
            colorChanged = true;
          }
          break;
        case "top": garment(["outer", "top"], "tops", hex); break;
        case "bottom": garment(["bottom"], "bottoms", hex); break;
        case "shoes": garment(["shoes"], null, hex); break;
      }
    }
    if (customColorsChanged) host.setCustomColors?.(colors);
    if (!runtimeReplay && !explicitCostumeVisibility && changedWardrobeSlots.length > 0) {
      syncHostCostumeVisibilityForWardrobe(host as Parameters<typeof syncHostCostumeVisibilityForWardrobe>[0], changedWardrobeSlots, wardrobeDraft);
    }
    if (runtimeReplay && wardrobeChanged) {
      if (typeof host.setWardrobeState !== "function") throw new Error("의상 원본을 재생할 수 있는 편집기가 필요해요.");
      host.setWardrobeState(wardrobeDraft);
    }

    // One merged Avatar Forge write per commit, exactly as the brief requires.
    if (mergedForge) host.handleAvatarForgeChange?.(mergedForge);
    if (nextIris !== undefined || nextHandPose !== undefined) {
      updateSession((current) => ({
        ...current,
        ...(nextIris === undefined ? {} : { irisColor: nextIris }),
        ...(nextHandPose === undefined ? {} : { lastHandPoseType: nextHandPose, handPoseTypes: { ...current.handPoseTypes, ...updatedHands } }),
      }));
    }
  if ((steps.length > 0 || colorChanged) && !runtimeReplay) host.invalidateViewport?.();
  return steps.length > 0 || colorChanged;
  }, [updateSession]);

  const replay = useCallback<CharacterShaperRuntimeBinding["replay"]>((steps, colors, expression) => {
    const before = captureHostState();
    try {
      runSteps(steps, colors, true);
      if (expression) {
        hostRef.current.setActiveExpressionId(expression.activeEntryId ?? "");
        hostRef.current.setExpressionWeights({ ...expression.weights });
      }
      return { ok: true, reason: null };
    } catch (error) {
      const reason = error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.shaper.documentApplyFailed", "캐릭터 문서를 화면에 적용하지 못했어요.");
      try {
        restoreHostState(before);
      } catch (restoreError) {
        const detail = restoreError instanceof Error ? restoreError.message : frozenStatus6Text("studio.frozenStatus6.shaper.restoreFailedDetail", "복원 오류");
        return { ok: false, reason: `${reason} · 이전 상태 복원도 실패했어요: ${detail}` };
      }
      return { ok: false, reason };
    }
  }, [captureHostState, restoreHostState, runSteps]);

  /* ---------------------------------------------------------------------- */
  /* Commit surface                                                          */
  /* ---------------------------------------------------------------------- */

  const cancelPreview = useCallback(() => {
    const previewState = previewRef.current;
    if (!previewState) return;
    previewRef.current = null;
    setPreviewEntryId(null);
    if (previewState.modelId === readString(hostRef.current.activeModelId)) {
      restoreHostState(previewState.before);
    }
  }, [restoreHostState]);

  const runPlan = useCallback((
    plan: CharacterApplyPlan, options?: CharacterSlotCommitOptions, original?: CharacterShaperHostState,
  ): CharacterShaperCommitResult => {
    const blocked = busyRef.current;
    if (blocked !== null) return { ok: false, plan, reason: blocked };
    if (previewRef.current !== null) return { ok: false, plan, reason: shaperPreviewLockReason() };
    if (plan.availability.status === "unavailable") {
      return { ok: false, plan, reason: plan.availability.reason ?? frozenStatus6Text("studio.frozenStatus6.shaper.modelUnavailable", "이 모델에는 적용할 수 없어요.") };
    }
    // Nothing to do (already applied) is a success with no history step, not a warning.
    if (plan.steps.length === 0) return { ok: true, plan, reason: null };
    const before = original ?? captureHostState();
    const pose = plan.steps[0];
    if (pose?.kind === "pose-preset" && pose.mirror) {
      const reason = applyMirroredHostPreset(hostRef.current, pose.presetId, before.customBones);
      if (reason) return { ok: false, plan, reason };
      const staged = planShaperGradePosePreset(gradeCharacterRef.current, pose.presetId);
      gradeCharacterRef.current = planShaperGradeMirror(staged.character).character;
    } else runSteps(plan.steps, plan.colors);
    const gaze = options?.gazeEdit;
    gaze?.apply();
    pushHistory(plan.label, before, gaze && { undo: gaze.undo, redo: gaze.apply });
    return { ok: true, plan, reason: null };
  }, [captureHostState, runSteps, pushHistory]);

  /** Precision edits share the commit path so one completed drag is one undo step, not many. */
  const commitPrecision = useCallback((label: string, apply: () => boolean) => {
    if (busyRef.current !== null) return;
    if (previewRef.current !== null) cancelPreview();
    const before = captureHostState();
    if (apply()) pushHistory(label, before);
  }, [cancelPreview, captureHostState, pushHistory]);

  const planContext = useMemo<CharacterSlotPlanContext>(() => ({
    snapshot,
    handSide: activePreview?.handSide ?? session.handSide,
  }), [activePreview?.handSide, snapshot, session.handSide]);

  const evaluate = useCallback(
    (entry: CharacterSlotEntry): CharacterSlotAvailability => evaluateCharacterSlotEntry(entry, profile),
    [profile],
  );

  const plan = useCallback(
    (entry: CharacterSlotEntry): CharacterApplyPlan => planCharacterSlotApply(entry, profile, planContext),
    [profile, planContext],
  );

  const planForContext = useCallback(
    (entry: CharacterSlotEntry, context: CharacterSlotPlanContext, options?: CharacterSlotCommitOptions) =>
      planCharacterSlotSelection(entry, profile, context, options),
    [profile],
  );

  const commit = useCallback<CharacterShaperBinding["commit"]>((entry, options) =>
    runPlan(planForContext(entry, planContext, options), options), [planContext, planForContext, runPlan]);

  const preview = useCallback((entry: CharacterSlotEntry): CharacterShaperCommitResult => {
    const context: CharacterSlotPlanContext = {
      snapshot,
      handSide: sessionRef.current.handSide,
    };
    const prepared = planForContext(entry, context);
    const blocked = busyRef.current;
    if (blocked !== null) return { ok: false, plan: prepared, reason: blocked };
    if (prepared.availability.status === "unavailable") {
      return {
        ok: false,
        plan: prepared,
        reason: prepared.availability.reason ?? frozenStatus6Text("studio.frozenStatus6.shaper.modelUnavailable", "이 모델에는 적용할 수 없어요."),
      };
    }
    const current = previewRef.current;
    if (current) {
      return current.entryId === entry.id
        ? { ok: true, plan: current.plan, reason: null }
        : { ok: false, plan: prepared, reason: shaperPreviewLockReason() };
    }
    if (prepared.steps.length === 0) return { ok: true, plan: prepared, reason: null };

    const before = captureHostState();
    previewRef.current = {
      modelId,
      entryId: entry.id,
      plan: prepared,
      before,
      snapshot,
      recipe,
      handSide: sessionRef.current.handSide,
    };
    setPreviewEntryId(entry.id);
    try {
      runSteps(prepared.steps);
      return { ok: true, plan: prepared, reason: null };
    } catch (error) {
      previewRef.current = null;
      setPreviewEntryId(null);
      restoreHostState(before);
      return {
        ok: false,
        plan: prepared,
        reason: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.shaper.previewUnavailable", "후보를 미리 볼 수 없어요."),
      };
    }
  }, [captureHostState, modelId, planForContext, recipe, restoreHostState, runSteps, snapshot]);

  const commitPreview = useCallback((entry: CharacterSlotEntry, options?: CharacterSlotCommitOptions): CharacterShaperCommitResult => {
    const current = previewRef.current;
    if (!current) return commit(entry, options);
    const blocked = busyRef.current;
    if (blocked !== null) return { ok: false, plan: current.plan, reason: blocked };
    if (current.entryId !== entry.id || current.modelId !== readString(hostRef.current.activeModelId)) {
      return { ok: false, plan: current.plan, reason: shaperPreviewLockReason() };
    }
    if (options?.mirrorPose || options?.preserveColor) {
      const prepared = planForContext(entry, current, options);
      cancelPreview();
      return runPlan(prepared, options, current.before);
    }
    previewRef.current = null;
    setPreviewEntryId(null);
    const gaze = options?.gazeEdit;
    gaze?.apply();
    pushHistory(current.plan.label, current.before, gaze && { undo: gaze.undo, redo: gaze.apply });
    return { ok: true, plan: current.plan, reason: null };
  }, [cancelPreview, commit, planForContext, pushHistory, runPlan]);

  const clear = useCallback((slot: CharacterSlotKind): CharacterShaperCommitResult | null => {
    const cleared = planCharacterSlotClear(slot, planContext);
    return cleared ? runPlan(cleared) : null;
  }, [planContext, runPlan]);

  const remove = useCallback((slot: CharacterSlotKind, entryId: string): CharacterShaperCommitResult | null => {
    const removal = planCharacterSlotRemove(slot, entryId, planContext);
    return removal ? runPlan(removal) : null;
  }, [planContext, runPlan]);

  const setHandSide = useCallback((side: CharacterHandSide) => {
    if (!HAND_SIDES.includes(side) || previewRef.current !== null) return;
    updateSession((current) => ({ ...current, handSide: side }));
    // 손을 확대해 둔 경우에만 편집할 손을 따라간다. 전신이나 양손을 비교하던 구도는 유지한다.
    const host = hostRef.current;
    if (side === "both" || host.status !== "ready" || host.viewportCameraInteractionLocked
      || host.isCapturing || host.isSharingPose || host.isThumbnailCapturing) return;
    const opposite = side === "left" ? "inspectRightHand" : "inspectLeftHand";
    if (host.activeCameraId === opposite && !host.viewportApiRef?.current?.detailView?.active) {
      host.setActiveCameraId(side === "left" ? "inspectLeftHand" : "inspectRightHand");
    }
  }, [updateSession]);

  const undo = useCallback(() => {
    if (busyRef.current !== null) return;
    if (previewRef.current !== null) {
      cancelPreview();
      return;
    }
    const restore = history.undo(captureHostState());
    if (restore) restoreHostState(restore);
  }, [history, cancelPreview, captureHostState, restoreHostState]);

  const redo = useCallback(() => {
    if (busyRef.current !== null) return;
    if (previewRef.current !== null) {
      cancelPreview();
      return;
    }
    const restore = history.redo(captureHostState());
    if (restore) restoreHostState(restore);
  }, [history, cancelPreview, captureHostState, restoreHostState]);

  const setCompareActive = useCallback((active: boolean) => {
    const baseline = baselineRef.current;
    if (!baseline || busyRef.current !== null || previewRef.current !== null) return;
    if (active) {
      if (compareStashRef.current) return;
      compareStashRef.current = captureHostState();
      restoreHostState(baseline);
      setCompareActiveState(true);
      return;
    }
    const stashed = compareStashRef.current;
    compareStashRef.current = null;
    if (stashed) restoreHostState(stashed);
    setCompareActiveState(false);
  }, [captureHostState, restoreHostState]);

  const resetToBaseline = useCallback(() => {
    const baseline = baselineRef.current;
    if (!baseline || busyRef.current !== null) return;
    if (previewRef.current !== null) {
      cancelPreview();
      return;
    }
    const before = captureHostState();
    restoreHostState(baseline);
    pushHistory("처음 상태로 되돌리기", before);
  }, [cancelPreview, captureHostState, restoreHostState, pushHistory]);

  const commitBodyShape = useCallback((forge: AvatarForgeState, label: string) => {
    const host = hostRef.current;
    if (host.handleAvatarForgeChange) commitPrecision(label, () => { host.handleAvatarForgeChange(forge); return true; });
  }, [commitPrecision]);
  const commitFaceParams = useCallback((face: Partial<CharacterHostSnapshot["forgeFace"]>, label: string) =>
    commitPrecision(label, () => runSteps([{ kind: "forge-face", face }])), [commitPrecision, runSteps]);
  const commitSemanticMorphs = useCallback((morphs: CharacterSemanticMorphBundle, label: string) =>
    commitPrecision(label, () => runSteps([{ kind: "semantic-morph", morphs }])), [commitPrecision, runSteps]);
  const commitHairParams = useCallback((hair: Record<string, unknown>, label: string) =>
    commitPrecision(label, () => runSteps([{ kind: "forge-hair", hair: hair as Partial<AvatarForgeHairParams> }])), [commitPrecision, runSteps]);
  const commitColor = useCallback((target: keyof CharacterRecipe["colors"], color: string | null) =>
    commitPrecision(`색: ${COLOR_LABELS[target]}`, () => runSteps([], { [target]: color })), [commitPrecision, runSteps]);

  const commitPreset = useCallback<CharacterShaperBinding["commitPreset"]>((preset, document, options) => {
    const blocked = busyRef.current;
    if (blocked !== null) return { ok: false, reason: blocked };
    if (previewRef.current !== null) return { ok: false, reason: shaperPreviewLockReason() };
    const host = hostRef.current;
    let prepared: ReturnType<typeof planCharacterPresetApplication>;
    try {
      prepared = planCharacterPresetApplication(document, preset, profile, planContext);
      const missing = prepared.requiredHostMethods.find((name) => typeof Reflect.get(host, name) !== "function");
      if (missing) throw new Error("프리셋의 모든 변경을 적용할 수 있는 편집기가 필요해요.");
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.shaper.presetApplyUnavailable", "프리셋을 적용할 수 없어요.") };
    }
    const before = captureHostState();
    try {
      runSteps(prepared.steps, prepared.colors);
      if (prepared.expression) {
        host.setActiveExpressionId(prepared.expression.activeEntryId ?? "");
        host.setExpressionWeights({ ...prepared.expression.weights });
      }
      pushHistory(`프리셋: ${preset.name}`, before, linkCharacterPresetInkHistory(options?.ink)); // G12: 펜선도 같은 단계
      return { ok: true, reason: null };
    } catch (error) {
      const reason = error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.shaper.presetApplyFailed", "프리셋을 적용하지 못했어요.");
      try {
        restoreHostState(before);
      } catch (restoreError) {
        const detail = restoreError instanceof Error ? restoreError.message : frozenStatus6Text("studio.frozenStatus6.shaper.restoreFailedDetail", "복원 오류");
        return { ok: false, reason: `${reason} · 이전 상태 복원도 실패했어요: ${detail}` };
      }
      return { ok: false, reason };
    }
  }, [profile, planContext, captureHostState, runSteps, restoreHostState, pushHistory]);

  /** 여러 슬롯 항목(얼굴 파츠 추천 등)을 기록 한 단계로 적용한다. 이 모델에서 못 쓰는 항목은 건너뛰고 알린다. */
  const commitEntries = useCallback<NonNullable<CharacterShaperBinding["commitEntries"]>>((entries, label) => {
    const blocked = busyRef.current ?? (previewRef.current !== null ? shaperPreviewLockReason() : null);
    if (blocked !== null) return { ok: false, applied: [], skipped: [], reason: blocked };
    const plans = entries.map((entry) => planForContext(entry, planContext));
    const usable = plans.filter((item) => item.availability.status !== "unavailable");
    const skipped = plans.filter((item) => item.availability.status === "unavailable")
      .map((item) => ({ entryId: item.entryId, reason: item.availability.reason ?? frozenStatus6Text("studio.frozenStatus6.shaper.modelUnavailable", "이 모델에는 적용할 수 없어요.") }));
    if (usable.length === 0) return { ok: false, applied: [], skipped, reason: skipped[0]?.reason ?? null };
    const before = captureHostState();
    runSteps(usable.flatMap((item) => item.steps));
    pushHistory(label, before);
    return { ok: true, applied: usable.map((item) => item.entryId), skipped, reason: null };
  }, [captureHostState, planContext, planForContext, pushHistory, runSteps]);


  const applyGradeRecommend = useCallback((image: ShaperImage) => {
    if (busyRef.current !== null || previewRef.current !== null) {
      return { ok: false, reason: busyRef.current ?? frozenStatus6Text("studio.frozenStatus6.shaper.recommendBusy", "미리보기 중에는 추천을 적용할 수 없어요.") };
    }
    const planned = planShaperGradeRecommend(image, gradeCharacterRef.current);
    if (!planned.ok) return { ok: false, reason: planned.reason };
    const before = captureHostState();
    let appliedAny = false;
    for (const entryId of planned.entryIds) {
      const entry = findCharacterSlotEntry(entryId);
      if (!entry) continue;
      const prepared = planForContext(entry, {
        snapshot,
        handSide: sessionRef.current.handSide,
      });
      if (prepared.steps.length === 0 && prepared.availability.status === "unavailable") continue;
      runSteps(prepared.steps);
      appliedAny = true;
    }
    gradeCharacterRef.current = planned.character;
    if (appliedAny) pushHistory(planned.label, before);
    return { ok: true, reason: null };
  }, [captureHostState, planForContext, pushHistory, runSteps, snapshot]);

  const applyGradePoseFromImage = useCallback((image: ShaperImage, source: "photo" | "camera" = "photo") => {
    if (busyRef.current !== null || previewRef.current !== null) {
      return { ok: false, reason: busyRef.current ?? frozenStatus6Text("studio.frozenStatus6.shaper.poseBusy", "미리보기 중에는 포즈를 적용할 수 없어요.") };
    }
    const planned = planShaperGradePoseFromImage(image, gradeCharacterRef.current, source);
    if (!planned.ok) return { ok: false, reason: planned.reason };
    gradeCharacterRef.current = planned.character;
    // Host photo/camera apply remains the bone applicator; grade session tracks the twin pose.
    return { ok: true, reason: null };
  }, []);

  const mirrorGradePose = useCallback(() => {
    if (busyRef.current !== null || previewRef.current !== null) return;
    const mirror = hostRef.current.handleMirrorPose;
    // Avoid advancing grade history when the host cannot mirror bones.
    if (typeof mirror !== "function") return;
    const planned = planShaperGradeMirror(gradeCharacterRef.current);
    const before = captureHostState();
    mirror.call(hostRef.current, "all");
    gradeCharacterRef.current = planned.character;
    pushHistory(planned.label, before);
  }, [captureHostState, pushHistory]);

  const mirrorGradePoseArms = useCallback(() => {
    if (busyRef.current !== null || previewRef.current !== null) return;
    const mirror = hostRef.current.handleMirrorPose;
    // Avoid advancing grade history when the host cannot mirror bones.
    if (typeof mirror !== "function") return;
    const planned = planShaperGradeMirror(gradeCharacterRef.current);
    const before = captureHostState();
    mirror.call(hostRef.current, "arms");
    gradeCharacterRef.current = planned.character;
    pushHistory(planned.label, before);
  }, [captureHostState, pushHistory]);

  const exportGradeSession = useCallback(() => serializeShaperSession(gradeCharacterRef.current), []);

  const importGradeSession = useCallback((raw: string) => {
    try {
      gradeCharacterRef.current = restoreShaperSession(raw);
      return true;
    } catch {
      return false;
    }
  }, []);

  return useMemo<CharacterShaperRuntimeBinding>(() => ({
    catalog: CHARACTER_SLOT_CATALOG,
    profile,
    snapshot,
    recipe,
    baselineRecipe,
    history: previewEntryId ? { ...history.state, redoLabel: null } : history.state,
    busyReason,
    handSide: session.handSide,
    compareActive,
    previewEntryId,
    evaluate,
    plan,
    commit,
    preview,
    cancelPreview,
    commitPreview,
    commitPreset,
    commitEntries,
    clear,
    remove,
    setHandSide,
    undo,
    redo,
    setCompareActive,
    resetToBaseline,
    commitBodyShape, commitFaceParams,
    commitSemanticMorphs,
    commitHairParams,
    commitColor,
    commitAccessory: (item, edit, label) => {
      const reason = busyRef.current ?? (previewRef.current || compareStashRef.current ? shaperPreviewLockReason() : null);
      if (reason !== null) return { ok: false, reason };
      return commitHostAccessory(hostRef.current, item, edit, apply => commitPrecision(label, apply));
    },
    commitEyeHighlight: eyeHighlight.commit,
    applyGradeRecommend,
    applyGradePoseFromImage,
    mirrorGradePose,
    mirrorGradePoseArms,
    exportGradeSession,
    importGradeSession,
    replay,
  }), [
    profile,
    snapshot,
    recipe,
    baselineRecipe,
    history.state,
    busyReason,
    session.handSide,
    compareActive,
    previewEntryId,
    evaluate,
    plan,
    commit,
    preview,
    cancelPreview,
    commitPreview,
    commitPreset,
    commitEntries,
    clear,
    remove,
    setHandSide,
    undo,
    redo,
    setCompareActive,
    resetToBaseline,
    commitBodyShape, commitFaceParams,
    commitSemanticMorphs,
    commitHairParams, commitColor, commitPrecision,
    eyeHighlight.commit,
    applyGradeRecommend,
    applyGradePoseFromImage,
    mirrorGradePose,
    mirrorGradePoseArms,
    exportGradeSession,
    importGradeSession,
    replay,
  ]);
}
