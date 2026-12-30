import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Euler, Quaternion } from "three";

import { createCharacterCompatibilityReport } from "../compatibility/character-compatibility-report";
import {
  assertCanonicalManifestMatchesModel,
  normalizeCharacterManifestSha256,
  parseCharacterCanonicalManifestV2,
  type CharacterCanonicalManifestV2,
  type LoadedCharacterModelIdentity,
} from "../assets/character-canonical-manifest";
import { createCharacterRenderGraphPlan } from "../render/character-render-graph";
import {
  characterPartPresetHasInk,
  characterPartPresetHasRecipe,
  createCharacterBundlePreset,
  createCharacterPartPreset,
  type CharacterPartPreset,
  type CharacterPresetScope,
} from "../presets/character-part-preset";
import { type CharacterPresetInkChoice } from "../presets/character-part-preset-ink";
import { characterPresetInkKeysForParts } from "../presets/character-part-preset-bundle";
import { createCharacterPartPresetStore } from "../presets/character-part-preset-store";
import { presetNotice, presetNoticeCopy, presetStoreErrorLabel } from "./character-preset-copy";
import { captureCharacterBundleInk, planCharacterPresetInkCommit, reconcileCommittedPresetInk, reconcilePendingPresetInk } from "./character-preset-ink-actions";
import { useCharacterSurfaceInkRuntime } from "../surface-ink/use-character-surface-ink-runtime";
import { useCharacterShaperMaterialSettings } from "../sculpt-workspace/character-sculpt-session-settings";
import { projectCharacterAccessories, validateCharacterAccessoryRestore } from "../sculpt-workspace/character-accessory-settings";
import { projectCharacterShaperDocument } from "../sculpt-workspace/character-sculpt-document-projection";
import {
  migrateCharacterDocumentV2ToV3,
  parseCharacterDocumentV3,
  validateCharacterDocumentV3,
} from "../document/character-document-document";
import { createCurrentStudioWebAuthoringRuntimePlan } from "../../web-runtime/studio-web-authoring-runtime";
import { useCharacterAuthoringAuthority, type CharacterPartCapture } from "./use-character-authoring-authority";
import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import { useCharacterCanonicalParts } from "./use-character-canonical-parts";
import { loadCharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink-storage";
import { useCharacterGroomRuntime } from "../groom/use-character-groom-runtime";
import { useCharacterPoseRuntime } from "../pose-document/use-character-pose-runtime";
import { useCharacterRenderExtras } from "../runtime/use-character-render-extras";
import { useCharacterDocumentBinding, type CharacterPoseHandSources } from "./use-character-document-binding";
import { characterDocumentCompatibilityView, characterRecipeWithHairCut } from "../application/character-sculpt-document-plan";
import { characterSurfaceInkProjectionKey } from "../application/character-authoring-sections";
import { projectCharacterGarmentLook } from "../application/character-garment-look-plan";
import { characterGarmentLookKey } from "../../contracts/character-document/character-garment-look";
import { characterEyeHighlightLookKey } from "../../contracts/character-document/character-eye-highlight";
import { useCharacterEyeHighlightRuntime } from "../runtime/use-character-eye-highlight-runtime";
import { useCharacterDocumentHostRuntime } from "./use-character-document-host-runtime";
import { projectCharacterHostFingerBones } from "../runtime/character-finger-authoring-projection";
import { captureCharacterPoseRuntimeV3, readCharacterPoseRuntimeSource, type CharacterPoseRuntimeSource } from "../pose-document/character-pose-runtime-adapter";
import { isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "../../vrm/studio-vrm-asset-runtime";
import { canAutoOrientStudioVrmWrist } from "../../vrm/studio-vrm-pose-bake";
import { characterBodyLayer } from "../application/character-document-body";
import { sanitizeAvatarForgeState, createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { normalizeStudioVrmPoseTranslations } from "../../vrm/studio-vrm-pose-translations";

import type { CharacterPoseRegion } from "../pose/character-pose";
import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { CharacterSlotKind } from "../sculpt-workspace/character-sculpt-contract";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

const PRESET_STORE = createCharacterPartPresetStore();
const MANIFEST_SQLITE_NAMESPACE = "studio-character-canonical-manifests-v12";
let manifestTail: Promise<unknown> = Promise.resolve();

const ALL_POSE_REGIONS: readonly CharacterPoseRegion[] = Object.freeze([
  "head",
  "torso",
  "left-arm",
  "right-arm",
  "left-leg",
  "right-leg",
  "left-hand",
  "right-hand",
]);

export interface CharacterPlatformWorkbenchState {
  readonly binding: CharacterShaperBinding;
  readonly modelId: string;
  readonly canonicalManifest: CharacterCanonicalManifestV2 | null;
  readonly canonicalError: string | null;
  readonly canonicalParts: ReturnType<typeof useCharacterCanonicalParts>;
  readonly compatibility: ReturnType<typeof createCharacterCompatibilityReport>;
  readonly document: ReturnType<typeof projectCharacterShaperDocument>;
  readonly documentV3: ReturnType<typeof migrateCharacterDocumentV2ToV3>;
  readonly authoring: ReturnType<typeof useCharacterAuthoringAuthority>;
  readonly groom: ReturnType<typeof useCharacterGroomRuntime>;
  readonly renderExtras: ReturnType<typeof useCharacterRenderExtras>;
  /** G10 눈 하이라이트 오버레이 상태(모델이 없으면 null). */
  readonly eyeHighlight: ReturnType<typeof useCharacterEyeHighlightRuntime>;
  readonly poseRuntime: ReturnType<typeof useCharacterPoseRuntime>;
  readonly hostRuntime: ReturnType<typeof useCharacterDocumentHostRuntime>;
  readonly webRuntime: ReturnType<typeof createCurrentStudioWebAuthoringRuntimePlan>;
  readonly renderGraph: ReturnType<typeof createCharacterRenderGraphPlan>;
  readonly presets: readonly CharacterPartPreset[];
  readonly presetStoreMessage: string | null;
  readonly selectedPoseRegions: readonly CharacterPoseRegion[];
  readonly setSelectedPoseRegions: (
    regions: readonly CharacterPoseRegion[],
  ) => void;
  readonly surfaceInk: ReturnType<typeof useCharacterSurfaceInkRuntime>;
  readonly notice: string | null;
  readonly importCanonicalManifest: (json: string) => Promise<boolean>;
  readonly removeCanonicalManifest: () => Promise<void>;
  readonly exportCanonicalManifest: () => string | null;
  readonly saveSlotPreset: (slot: CharacterSlotKind, name: string) => Promise<boolean>;
  /** G12: 체크리스트로 고른 파츠(와 그 위의 펜선)를 묶음 프리셋으로 저장한다. */
  readonly saveBundlePreset: (input: CharacterBundlePresetRequest) => Promise<boolean>;
  /** `inkChoice` 는 펜선을 담은 프리셋에서만 쓴다(프리셋 펜선 사용 · 내 펜선 유지 · 둘 다). */
  readonly applyPreset: (preset: CharacterPartPreset, inkChoice?: CharacterPresetInkChoice) => boolean;
  readonly removePreset: (presetId: string) => Promise<void>;
  readonly exportPresets: () => string;
  readonly importPresets: (json: string) => Promise<number>;
  readonly stabilizeCurrentPose: () => boolean;
}

export interface CharacterBundlePresetRequest {
  readonly name: string;
  readonly parts: readonly string[];
  readonly includeInk: boolean;
  readonly scope: CharacterPresetScope;
}

function withManifestStorage<T>(operation: (storage: StudioAsyncKeyValueStore) => Promise<T>): Promise<T> {
  const run = async () => {
    const { acquireStudioLocalDatabase } = await import("../../workspace/local-database-runtime");
    return operation((await acquireStudioLocalDatabase()).asAsyncKeyValueStore(MANIFEST_SQLITE_NAMESPACE));
  };
  const result = manifestTail.then(run, run);
  manifestTail = result.then(() => undefined, () => undefined);
  return result;
}

function readLoadedModelIdentity(h: StudioVrmPoserHost, modelId: string): LoadedCharacterModelIdentity {
  const rawVersion = h.vrm?.meta && typeof h.vrm.meta === "object" && "version" in h.vrm.meta ? h.vrm.meta.version : undefined;
  const version = typeof rawVersion === "string" && rawVersion.trim().length > 0 ? rawVersion.trim() : null;
  const entries: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  const activeEntry = h.cutPaintSession && h.cutPaintSession.entry.id === modelId
    ? h.cutPaintSession.entry
    : entries.find((entry) => entry.id === modelId);
  return {
    version,
    contentSha256: normalizeCharacterManifestSha256(activeEntry?.contentHash),
  };
}

function readManifest(modelId: string, loaded: LoadedCharacterModelIdentity): Promise<CharacterCanonicalManifestV2 | null> {
  return withManifestStorage(async (storage) => {
    const raw = await storage.get(modelId);
    if (!raw) return null;
    const parsed = parseCharacterCanonicalManifestV2(JSON.parse(raw));
    assertCanonicalManifestMatchesModel(parsed, modelId, loaded, "stored");
    return parsed;
  });
}

function saveManifest(modelId: string, manifest: CharacterCanonicalManifestV2): Promise<void> {
  const serialized = JSON.stringify(manifest);
  return withManifestStorage((storage) => storage.set(modelId, serialized));
}

function activeModelId(
  h: StudioVrmPoserHost,
  binding: CharacterShaperBinding,
): string {
  return typeof h.activeModelId === "string" && h.activeModelId.trim().length > 0
    ? h.activeModelId
    : (binding.profile.modelId ?? "unloaded-character");
}

function customBones(
  source: PoseBoneMap | undefined,
  runtime: CharacterPoseRuntimeSource | null,
): Record<string, readonly [number, number, number]> {
  if (!source || typeof source !== "object" || Array.isArray(source)) return {};
  const values: Record<string, readonly [number, number, number]> = {};
  for (const [bone, entry] of Object.entries(source)) {
    // 생성 아바타처럼 가슴 · 목 · 어깨 관절이 없는 리그도 있다. 스폰 포즈가 남긴 그런 관절 회전까지 문서 포즈로
    // 옮기면 포즈 복원이 관절 누락으로 거절돼 셰이퍼 전체가 잠기므로, 지금 모델에 있는 사람형 관절만 옮긴다.
    if (!isStudioHumanoidBoneName(bone) || (runtime && !runtime.humanoid.getNormalizedBoneNode(bone))) continue;
    const value = entry && typeof entry === "object" && "rotation" in entry ? entry.rotation : entry;
    if (
      !Array.isArray(value) ||
      value.length !== 3 ||
      !value.every(
        (item) => typeof item === "number" && Number.isFinite(item),
      )
    ) {
      continue;
    }
    values[bone] = [value[0], value[1], value[2]];
  }
  // 손목을 저절로 돌리는 팔에서 적힌 손 각도는 돌리기 전 값이다. 모델에서 읽은 손을 쓴다.
  if (runtime) for (const side of ["left", "right"] as const) {
    if (canAutoOrientStudioVrmWrist(source, side)) delete values[`${side}Hand`];
  }
  return values;
}

function quaternionBones(
  values: Readonly<Record<string, readonly [number, number, number]>>,
) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(values).map(([bone, value]) => {
        const quaternion = new Quaternion()
          .setFromEuler(new Euler(value[0], value[1], value[2], /Hand|Arm|Finger/u.test(bone) ? "YXZ" : "XYZ"))
          .normalize();
        return [
          bone,
          Object.freeze([
            quaternion.x,
            quaternion.y,
            quaternion.z,
            quaternion.w,
          ] as const),
        ];
      }),
    ),
  );
}

export function useCharacterPlatformWorkbench(
  h: StudioVrmPoserHost,
  binding: CharacterShaperBinding,
  options: {
    readonly documentAuthority?: boolean; readonly legacyEditing?: boolean; readonly readOnlyCapture?: boolean;
    readonly capturePart?: CharacterPartCapture;
    readonly documentId?: string; readonly placementScene?: StudioVrmSceneDocument; readonly surfaceInkOutline?: string | null;
  } = {},
): CharacterPlatformWorkbenchState {
  const modelId = activeModelId(h, binding);
  const loadedIdentity = readLoadedModelIdentity(h, modelId);
  const loadedVersion = loadedIdentity.version;
  const loadedContentSha256 = loadedIdentity.contentSha256;
  const scopeRef = useRef({ active: false });
  const manifestGenerationRef = useRef(0);
  const documentClock = useMemo(() => ({ modelId, createdAt: new Date().toISOString() }), [modelId]);
  const [canonicalManifest, setCanonicalManifest] =
    useState<CharacterCanonicalManifestV2 | null>(null);
  const [canonicalError, setCanonicalError] = useState<string | null>(null);
  const manifestIdentity = useMemo(() => ({ modelId, loadedVersion, loadedContentSha256 }),
    [modelId, loadedVersion, loadedContentSha256]);
  const [resolvedManifest, setResolvedManifest] = useState<typeof manifestIdentity | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedPoseRegions, setSelectedPoseRegionsState] = useState<
    readonly CharacterPoseRegion[]
  >(ALL_POSE_REGIONS);
  const presetSnapshot = useSyncExternalStore(
    PRESET_STORE.subscribe,
    PRESET_STORE.getSnapshot,
    PRESET_STORE.getSnapshot,
  );

  useEffect(() => {
    void PRESET_STORE.refresh();
  }, []);
  useEffect(() => {
    const scope = { active: true };
    scopeRef.current = scope;
    const generation = ++manifestGenerationRef.current;
    setCanonicalManifest(null);
    setCanonicalError(null);
    setResolvedManifest(null);
    void readManifest(modelId, { version: loadedVersion, contentSha256: loadedContentSha256 }).then((manifest) => {
      if (scope.active && generation === manifestGenerationRef.current) setCanonicalManifest(manifest);
    }).catch((error: unknown) => {
      if (scope.active && generation === manifestGenerationRef.current) {
        setCanonicalError(error instanceof Error ? error.message : "공식 캐릭터 매니페스트를 읽지 못했어요.");
      }
    }).finally(() => {
      if (scope.active && generation === manifestGenerationRef.current) setResolvedManifest(manifestIdentity);
    });
    return () => { scope.active = false; };
  }, [modelId, loadedVersion, loadedContentSha256, manifestIdentity]);

  const compatibility = useMemo(
    () =>
      createCharacterCompatibilityReport(binding.profile, {
        canonical: canonicalManifest !== null,
        sourceRevision:
          canonicalManifest?.identity.rendererRevision ??
          "character-capability-profile-v1",
      }),
    [binding.profile, canonicalManifest],
  );

  const forge = useMemo(() => h.avatarForgeState ? sanitizeAvatarForgeState(h.avatarForgeState) : null, [h.avatarForgeState]);
  const document = useMemo(
    () => {
      const base = projectCharacterShaperDocument({
        documentId: options.documentId ?? `character-shaper:${modelId}`,
        recipe: characterRecipeWithHairCut(binding.snapshot, binding.recipe),
        snapshot: binding.snapshot,
        profile: binding.profile,
        assetId: modelId,
        assetVersion: canonicalManifest?.identity.version ?? "legacy-runtime",
        contentSha256: canonicalManifest?.provenance.contentSha256 ?? null,
        canonical: canonicalManifest !== null,
        topologyFamily: canonicalManifest?.identity.topologyFamily ?? undefined,
        topologyRevision: canonicalManifest?.identity.topologyRevision ?? undefined,
        rigRevision: canonicalManifest?.identity.rigRevision ?? undefined,
        morphRevision: canonicalManifest?.identity.morphRevision ?? undefined,
        rendererRevision: canonicalManifest?.identity.rendererRevision ?? undefined,
        transparentBackground: Boolean(h.transparentBackground),
        backgroundColor:
          typeof h.insertBackgroundColor === "string"
            ? h.insertBackgroundColor
            : "#ffffff",
        revision: binding.history.length,
        now: documentClock.createdAt,
      });
      const accessories = projectCharacterAccessories(base.recipe.accessories, h.vrmPropItems ?? []);
      // 부위 프리셋과 원고가 같은 커트 및 원본 표시 설정을 저장한다.
      const slots = { ...base.recipe.slots };
      if (slots.hair) {
        const hair = (forge ?? createAvatarForgeState()).hair;
        const overrides = Object.fromEntries(Object.entries(hair).map(([key, value]) => [`hair.${key}`, value]));
        slots.hair = { ...slots.hair, overrides };
      }
      return { ...base, recipe: { ...base.recipe, slots, accessories } };
    },
    [
      forge,
      h.vrmPropItems,
      binding.history.length,
      binding.profile,
      binding.recipe,
      binding.snapshot,
      canonicalManifest,
      documentClock,
      options.documentId,
      h.insertBackgroundColor,
      h.transparentBackground,
      modelId,
    ],
  );

  const rawBaseYaw: unknown = h.vrm?.scene?.userData?.[STUDIO_VRM_BASE_ROTATION_Y_KEY];
  const modelBaseYaw = typeof rawBaseYaw === "number" && Number.isFinite(rawBaseYaw) ? rawBaseYaw : 0;
  const handSources = useMemo<CharacterPoseHandSources | undefined>(() =>
    options.documentAuthority && document.documentId && h.vrm ? new WeakMap() : undefined,
  [options.documentAuthority, document.documentId, h.vrm]);
  const { presetHands, manualHands } = handSources?.get(h.fingerEdits) ?? {};
  const authoredFingers = useMemo(() => projectCharacterHostFingerBones(h.vrm, h.fingerEdits, { manualHands }),
    [h.vrm, h.fingerEdits, manualHands]);
  const documentV3Projection = useMemo(() => {
    const migrated = migrateCharacterDocumentV2ToV3(document);
    const runtime = readCharacterPoseRuntimeSource(h.vrm);
    const captured = runtime ? captureCharacterPoseRuntimeV3({
      source: runtime, poseId: migrated.pose.poseId, generationId: migrated.pose.generationId,
    }) : migrated.pose;
    const translations = normalizeStudioVrmPoseTranslations(h.poseTranslations)?.root;
    const yaw = typeof h.bodyRotation === "number" && Number.isFinite(h.bodyRotation)
      ? h.bodyRotation + modelBaseYaw : null;
    const rotation = yaw === null ? captured.root.rotation
      : new Quaternion().setFromEuler(new Euler(0, yaw, 0)).toArray();
    const garments = projectCharacterGarmentLook(h.wardrobeState, h.costumeState, h.customColors);
    // 호스트 이력 바인딩의 눈 하이라이트(문서 권한 모드의 런타임 바인딩에는 없다).
    const eyeHighlight = binding.snapshot.eyeHighlight;
    return validateCharacterDocumentV3({
      ...migrated,
      look: { ...migrated.look, ...(garments ? { garments } : {}), ...(eyeHighlight ? { eyeHighlight } : {}) },
      deformation: forge ? { layers: [...migrated.deformation.layers, characterBodyLayer(forge)] } : migrated.deformation,
      pose: {
        ...migrated.pose,
        ...(presetHands ? { presetHands } : {}),
        bones: { ...captured.bones, ...quaternionBones(customBones(h.customBones, runtime)), ...authoredFingers },
        root: {
          position: [translations?.[0] ?? captured.root.position[0], typeof h.customYOffset === "number" && Number.isFinite(h.customYOffset) ? h.customYOffset : captured.root.position[1], translations?.[2] ?? captured.root.position[2]],
          rotation: [rotation[0], rotation[1], rotation[2], rotation[3]],
        },
      },
    });
  }, [document, authoredFingers, presetHands, forge, h.vrm, h.customBones, h.customYOffset, h.poseTranslations, h.bodyRotation, modelBaseYaw, h.wardrobeState, h.costumeState, h.customColors, binding.snapshot.eyeHighlight]);
  const sourceFingerprint = useMemo(() => JSON.stringify({
    model: documentV3Projection.model,
    compatibility: documentV3Projection.compatibility,
    recipe: documentV3Projection.recipe,
    deformation: documentV3Projection.deformation,
    colors: documentV3Projection.look.colors,
    garments: characterGarmentLookKey(documentV3Projection.look.garments),
    eyeHighlight: characterEyeHighlightLookKey(documentV3Projection.look.eyeHighlight),
    expression: documentV3Projection.expression,
    pose: { root: documentV3Projection.pose.root, bones: documentV3Projection.pose.bones,
      poseId: documentV3Projection.pose.poseId, presetHands: documentV3Projection.pose.presetHands },
    transparent: documentV3Projection.output.transparent,
  }), [documentV3Projection]);
  // 실행 취소로 저작 각도 자체가 달라진 마디는 화면의 회전 복원과 같은 기준으로 처리한다.
  // 잠근 뒤 다른 마디만 바뀌어 굽힘 축이 뒤집힌 경우에는 원래 회전을 지킨다.
  const previousFingers = useRef(h.fingerEdits);
  const rotationLocks = h.isRestoringRef?.current ? h.lockedPoseBones?.filter(name => {
    const previous = previousFingers.current?.[name], next = h.fingerEdits?.[name];
    return previous && next ? previous.every((angle, i) => Math.abs(angle - next[i]) < 1e-7) : previous === next;
  }) : h.lockedPoseBones;
  useEffect(() => { previousFingers.current = h.fingerEdits; }, [h.fingerEdits]);
  const authoring = useCharacterAuthoringAuthority(
    documentV3Projection,
    sourceFingerprint,
    {
      placementScene: options.placementScene,
      capturePart: options.capturePart,
      projectPlacementFingers: (fingers, hands) => projectCharacterHostFingerBones(h.vrm, fingers, { presetHands: hands }),
      modelBaseYaw,
      autosave: !options.readOnlyCapture,
      synchronizeProjection: options.documentAuthority !== true || options.legacyEditing === true,
      lockedPoseBones: rotationLocks,
      // 부위별 복원에서 뼈대 호환성을 검사하기 전 공식 모델의 정보까지 기다린다.
      enabled: (!options.documentAuthority || (h.status === "ready" && Boolean(h.vrm)))
        && (!options.capturePart || (resolvedManifest === manifestIdentity && Boolean(options.placementScene))),
      initializeDocument: async (initial) => validateCharacterDocumentV3({
        ...initial,
        surfaceInk: await loadCharacterSurfaceInkDocument(
          initial.documentId.trim().length > 0 ? initial.documentId : initial.model.assetId,
        ),
      }),
    },
  );
  const documentBinding = useCharacterDocumentBinding(binding, authoring, h, options.placementScene?.pose.fingerOverrides, handSources);
  const uiBinding = options.documentAuthority ? documentBinding : binding;
  const authorityDocument = characterDocumentCompatibilityView(authoring.snapshot.document);
  const documentV3 = authoring.snapshot.previewDocument ?? authoring.snapshot.document;
  // 「외곽선 색 따라가기」 펜선은 세션 외곽선 색을 따른다(바뀌면 리본 색만 제자리에서 바꾼다).
  const { shaperMaterial } = useCharacterShaperMaterialSettings();
  const surfaceInk = useCharacterSurfaceInkRuntime({
    h,
    modelKey: modelId,
    storageKey: documentV3.documentId,
    revisionKey: characterSurfaceInkProjectionKey(documentV3),
    authoringDocument: documentV3.surfaceInk,
    readAuthoringSnapshot: authoring.authority.getSnapshot,
    authoringReady: authoring.hydrated,
    authoringEditable: authoring.snapshot.previewCommandId === null,
    onDocumentChange: (next) => {
      const current = authoring.authority.getSnapshot().document;
      const result = authoring.dispatch({
        commandId: `character.ink/${current.revision}`,
        label: "3D 펜선 편집",
        source: "user",
        expectedDocumentId: current.documentId,
        expectedRevision: current.revision,
        operations: [{ kind: "replace-surface-ink", surfaceInk: next }],
      });
      return result.status === "applied" || result.status === "noop";
    },
    authoringUndo: authoring.undo,
    authoringRedo: authoring.redo,
    authoringCanUndo: authoring.snapshot.canUndo,
    authoringCanRedo: authoring.snapshot.canRedo,
    onPresetInkReconciled: (next) => {
      const current = authoring.authority.getSnapshot().document;
      if (current.surfaceInk === next) return;
      authoring.authority.replaceDocument(
        validateCharacterDocumentV3({ ...current, surfaceInk: next }),
        { clearHistory: false },
      );
    },
    // 작업실에서는 이 훅의 자식인 재질 설정 패널에서 고른 실제 외곽선 색을 사용한다.
    outline: options.surfaceInkOutline === undefined ? shaperMaterial : { outlineColorHex: options.surfaceInkOutline },
  });
  const hostRuntime = useCharacterDocumentHostRuntime({ h, binding, current: document, authoring });
  const authoringEditable = authoring.hydrated && authoring.snapshot.previewCommandId === null;
  useEffect(() => {
    if (!authoringEditable) return;
    const current = authoring.authority.getSnapshot().document;
    const upgraded = reconcilePendingPresetInk(h.captureRef, modelId, current.surfaceInk);
    if (!upgraded) return;
    authoring.authority.replaceDocument(validateCharacterDocumentV3({ ...current, surfaceInk: upgraded }), { clearHistory: false });
  }, [authoring.authority, authoringEditable, documentV3.surfaceInk, h.avatarForgeState, h.captureRef, h.captureSceneGeneration, h.vrm, h.vrmPropItems, h.wardrobeState, hostRuntime.pending, modelId]);
  const renderExtras = useCharacterRenderExtras({ h, document: documentV3, enabled: authoring.hydrated });
  const eyeHighlight = useCharacterEyeHighlightRuntime({ h, look: documentV3.look.eyeHighlight, enabled: authoring.hydrated });
  const groom = useCharacterGroomRuntime({
    h, document: documentV3, modelKey: modelId, enabled: authoring.hydrated,
    originalHairMaterial: binding.profile.originalHairColors?.dominantMaterial,
  });
  const poseRuntime = useCharacterPoseRuntime({ h, authoring, selectedRegions: selectedPoseRegions });
  const webRuntime = useMemo(
    () => createCurrentStudioWebAuthoringRuntimePlan(),
    [],
  );
  const hasSurfacePaint = Boolean(
    h.texturePaintSnapshot?.history.undoCount || h.texturePaintSnapshot?.targets.length,
  );
  const renderGraph = useMemo(
    () =>
      createCharacterRenderGraphPlan({
        compatibility,
        canonicalManifest,
        hasSurfacePaint,
        hasSurfaceInk: surfaceInk.strokeCount > 0,
      }),
    [
      canonicalManifest,
      compatibility,
      hasSurfacePaint,
      surfaceInk.strokeCount,
    ],
  );
  const canonicalParts = useCharacterCanonicalParts({
    h,
    manifest: canonicalManifest,
    modelId,
    onNotice: setNotice,
  });

  const importCanonicalManifest = useCallback(
    async (json: string): Promise<boolean> => {
      const scope = scopeRef.current;
      const generation = ++manifestGenerationRef.current;
      try {
        const parsed = parseCharacterCanonicalManifestV2(JSON.parse(json));
        assertCanonicalManifestMatchesModel(parsed, modelId, { version: loadedVersion, contentSha256: loadedContentSha256 }, "import");
        await saveManifest(modelId, parsed);
        if (!scope.active) return false;
        setCanonicalManifest(parsed);
        if (generation !== manifestGenerationRef.current) return false;
        setCanonicalError(null);
        setNotice("공식 캐릭터 매니페스트를 연결했어요.");
        return true;
      } catch (error) {
        if (!scope.active || generation !== manifestGenerationRef.current) return false;
        const message =
          error instanceof Error
            ? error.message
            : "공식 캐릭터 매니페스트를 불러오지 못했어요.";
        setCanonicalError(message);
        setNotice(message);
        return false;
      }
    },
    [modelId, loadedVersion, loadedContentSha256],
  );

  const removeCanonicalManifest = useCallback(async () => {
    const scope = scopeRef.current;
    const generation = ++manifestGenerationRef.current;
    try {
      await withManifestStorage((storage) => storage.delete(modelId));
      if (!scope.active) return;
      setCanonicalManifest(null);
      if (generation !== manifestGenerationRef.current) return;
      setCanonicalError(null);
      setNotice("공식 캐릭터 연결을 해제하고 호환 모드로 전환했어요.");
    } catch (error) {
      if (!scope.active || generation !== manifestGenerationRef.current) return;
      const message = error instanceof Error ? error.message : "공식 캐릭터 연결을 해제하지 못했어요.";
      setCanonicalError(message);
      setNotice(message);
    }
  }, [modelId]);

  const saveSlotPreset = useCallback(
    async (slot: CharacterSlotKind, name: string): Promise<boolean> => {
      const scope = scopeRef.current;
      try {
        const preset = createCharacterPartPreset({
          presetId: `${slot}:${Date.now().toString(36)}`,
          name,
          kind: "slot",
          scope: "personal",
          document: options.documentAuthority ? authorityDocument : document,
          slot,
        });
        const result = await PRESET_STORE.save(preset);
        if (!scope.active) return false;
        if (result.status === "error") {
          throw new Error(result.message ?? "프리셋을 저장하지 못했어요.");
        }
        setNotice(presetNotice("{name} 프리셋을 저장했어요.", "Saved preset {name}.", { name: preset.name }));
        return true;
      } catch (error) {
        if (!scope.active) return false;
        setNotice(
          error instanceof Error
            ? presetStoreErrorLabel(presetNoticeCopy, error.message)
            : presetNotice("프리셋을 저장하지 못했어요. 다시 시도해 주세요.", "Could not save the preset. Try again."),
        );
        return false;
      }
    },
    [document, options.documentAuthority, authorityDocument],
  );

  const saveBundlePreset = useCallback(async (request: CharacterBundlePresetRequest): Promise<boolean> => {
    const scope = scopeRef.current;
    try {
      const inkKeys = request.includeInk ? characterPresetInkKeysForParts(request.parts) : [];
      const captured = captureCharacterBundleInk({ captureRef: h.captureRef, vrm: h.vrm, document: authoring.authority.getSnapshot().document.surfaceInk, inkKeys });
      const thumbnail = await renderBundleThumbnail(h.captureRef, h.vrm, request.parts);
      if (!scope.active) return false;
      const preset = createCharacterBundlePreset({
        presetId: `bundle:${Date.now().toString(36)}`,
        name: request.name,
        scope: request.scope,
        document: options.documentAuthority ? authorityDocument : document,
        parts: request.parts,
        ink: captured.ink,
        thumbnail,
      });
      const result = await PRESET_STORE.save(preset);
      if (!scope.active) return false;
      if (result.status === "error") throw new Error(result.message ?? "프리셋을 저장하지 못했어요.");
      const strokes = preset.payload.ink?.strokes.length ?? 0;
      setNotice([
        presetNotice("{name} 프리셋을 저장했어요.", "Saved preset {name}.", { name: preset.name }),
        strokes > 0 ? presetNotice("펜선 {count}획을 담았어요.", "Included ink strokes ({count}).", { count: strokes }) : request.includeInk ? presetNotice("고른 파츠 위에 담을 펜선이 없었어요.", "There was no ink on the selected parts to include.") : null,
        captured.skipped > 0 ? presetNotice("{count}획은 표시 중이 아니거나 메시를 찾지 못해 빼었어요.", "Skipped {count} strokes because they were hidden or their meshes could not be found.", { count: captured.skipped }) : null,
        captured.reason,
      ].filter(Boolean).join(" "));
      return true;
    } catch (error) {
      if (!scope.active) return false;
      setNotice(error instanceof Error ? presetStoreErrorLabel(presetNoticeCopy, error.message) : presetNotice("프리셋을 저장하지 못했어요. 다시 시도해 주세요.", "Could not save the preset. Try again."));
      return false;
    }
  }, [authoring.authority, authorityDocument, document, h.captureRef, h.vrm, options.documentAuthority]);

  const applyPreset = useCallback(
    (preset: CharacterPartPreset, inkChoice?: CharacterPresetInkChoice): boolean => {
      const target = options.documentAuthority ? authorityDocument : document;
      let summary = "";
      let committed: { readonly ok: boolean; readonly reason: string | null };
      const plan = inkChoice && characterPartPresetHasInk(preset) ? planCharacterPresetInkCommit({
        preset, choice: inkChoice, captureRef: h.captureRef, vrm: h.vrm, modelKey: modelId,
        current: authoring.authority.getSnapshot().document.surfaceInk, layerId: surfaceInk.activeLayerId,
        write: (next) => {
          const current = authoring.authority.getSnapshot().document;
          const receipt = authoring.dispatch({
            commandId: `character.preset-ink/${current.revision}`, label: presetNotice("프리셋 펜선: {name}", "Preset ink: {name}", { name: preset.name }), source: "user",
            expectedDocumentId: current.documentId, expectedRevision: current.revision,
            operations: [{ kind: "replace-surface-ink", surfaceInk: next }],
          });
          return receipt.status === "applied" || receipt.status === "noop";
        },
      }) : null;
      if (plan && !plan.ok) {
        setNotice(plan.reason);
        return false;
      }
      if (plan) {
        summary = plan.summary;
        committed = uiBinding.commitPreset(preset, target, { ink: plan.ink });
      } else if (!characterPartPresetHasRecipe(preset) && characterPartPresetHasInk(preset)) {
        setNotice(presetNotice("이 프리셋은 펜선만 담고 있어요. 「프리셋 펜선 사용」이나 「둘 다」를 골라 주세요.", "This preset contains only ink. Choose Use preset ink or Keep both."));
        return false;
      } else {
        committed = uiBinding.commitPreset(preset, target);
      }
      if (!committed.ok) {
        setNotice(committed.reason ? presetStoreErrorLabel(presetNoticeCopy, committed.reason) : presetNotice("프리셋을 적용하지 못했어요.", "Could not apply the preset."));
        return false;
      }
      if (plan && authoring.snapshot.previewCommandId === null) {
        const currentDoc = authoring.authority.getSnapshot().document;
        const promoted = reconcileCommittedPresetInk({
          captureRef: h.captureRef, modelKey: modelId, current: currentDoc.surfaceInk, stats: plan.stats, choice: inkChoice ?? "both",
        });
        if (promoted) {
          authoring.authority.replaceDocument(validateCharacterDocumentV3({ ...currentDoc, surfaceInk: promoted.surfaceInk }), { clearHistory: false });
          summary = promoted.summary;
        }
      }
      setNotice([presetNotice("{name} 프리셋을 적용했어요.", "Applied preset {name}.", { name: preset.name }), summary].filter(Boolean).join(" "));
      return true;
    },
    [uiBinding, options.documentAuthority, authorityDocument, document, authoring, h.captureRef, h.vrm, modelId, surfaceInk.activeLayerId],
  );

  const exportPresets = useCallback(
    () => JSON.stringify(PRESET_STORE.getSnapshot().presets, null, 2),
    [],
  );
  const importPresets = useCallback(async (json: string): Promise<number> => {
    const scope = scopeRef.current;
    try {
      const values: unknown = JSON.parse(json);
      if (!Array.isArray(values) || values.length > 500) {
        throw new Error("프리셋 목록 형식이 올바르지 않아요.");
      }
      const result = await PRESET_STORE.saveMany(values);
      if (!scope.active) return 0;
      if (result.status === "error") {
        throw new Error(result.message ?? "프리셋 저장에 실패했어요.");
      }
      const count = values.length;
      setNotice(presetNotice("프리셋 {count}개를 불러왔어요.", count === 1 ? "Imported {count} preset." : "Imported {count} presets.", { count }));
      return count;
    } catch (error) {
      if (!scope.active) return 0;
      setNotice(
        error instanceof Error
          ? presetStoreErrorLabel(presetNoticeCopy, error.message)
          : presetNotice("프리셋을 불러오지 못했어요. 다시 시도해 주세요.", "Could not import presets. Try again."),
      );
      return 0;
    }
  }, []);


  const renderProblem = hostRuntime.error
    ?? poseRuntime.runtimeError
    ?? (documentV3.groom.groups.length > 0 ? groom.error ?? (!groom.supported ? groom.reason : null) : null)
    ?? (documentV3.geometryStrokes.strokes.length > 0 || documentV3.look.materialOverrides.length > 0 ? renderExtras.error : null);
  const renderPending = hostRuntime.pending || poseRuntime.pending || (documentV3.groom.groups.length > 0 && (groom.status === "building" || groom.status === "idle"))
    || ((documentV3.geometryStrokes.strokes.length > 0 || documentV3.look.materialOverrides.length > 0) && (renderExtras.status === "building" || renderExtras.status === "idle"));
  const visibleBinding = options.documentAuthority ? { ...uiBinding,
    busyReason: uiBinding.busyReason ?? renderProblem ?? (renderPending ? "캐릭터 원본을 화면에 적용하는 중이에요." : null),
    precisionEditor: uiBinding.precisionEditor && { ...uiBinding.precisionEditor,
      canContinue: uiBinding.precisionEditor.canContinue && !renderProblem },
    previewEntryId: uiBinding.previewEntryId ?? authoring.snapshot.previewCommandId,
  } : uiBinding;
  return Object.freeze({
    binding: visibleBinding,
    modelId,
    canonicalManifest,
    canonicalError,
    canonicalParts,
    compatibility,
    document: options.documentAuthority ? authorityDocument : document,
    documentV3,
    authoring: options.documentAuthority ? {
      ...authoring,
      importJson: async (raw: string, sessionEdit?: CharacterAuthoringSessionEdit) => {
        try {
          const current = authoring.authority.getSnapshot().document;
          const target = parseCharacterDocumentV3(JSON.parse(raw));
          if (target.model.assetId !== current.model.assetId) throw new Error("현재 모델과 원고의 모델이 달라요.");
          validateCharacterAccessoryRestore(current.recipe.accessories, target.recipe.accessories, h, binding.profile.propsReady);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "캐릭터 원고를 복원하지 못했어요.");
          return false;
        }
        return authoring.importJson(raw, sessionEdit);
      },
    } : authoring,
    groom,
    renderExtras,
    eyeHighlight,
    poseRuntime,
    hostRuntime,
    webRuntime,
    renderGraph,
    presets: presetSnapshot.presets,
    presetStoreMessage: presetSnapshot.message,
    selectedPoseRegions,
    setSelectedPoseRegions: (regions: readonly CharacterPoseRegion[]) =>
      setSelectedPoseRegionsState(Object.freeze([...regions])),
    surfaceInk,
    notice,
    importCanonicalManifest,
    removeCanonicalManifest,
    exportCanonicalManifest: () =>
      canonicalManifest ? JSON.stringify(canonicalManifest, null, 2) : null,
    saveSlotPreset,
    saveBundlePreset,
    applyPreset,
    removePreset: async (presetId: string) => {
      await PRESET_STORE.remove(presetId);
    },
    exportPresets,
    importPresets,
    stabilizeCurrentPose: poseRuntime.previewStabilization,
  });
}

/** 썸네일 렌더러는 저장할 때만 지연 로드한다. 실패해도 프리셋은 썸네일 없이 저장한다. */
async function renderBundleThumbnail(
  captureRef: { readonly current?: unknown } | null | undefined,
  vrm: StudioVrmPoserHost["vrm"],
  parts: readonly string[],
): Promise<string | null> {
  const capture = captureRef?.current;
  // 장면이 없으면 렌더러 모듈을 불러오지 않는다(저장이 그만큼 늦어지지 않게).
  if (!capture || typeof capture !== "object" || !("scene" in capture) || !capture.scene) return null;
  try {
    const { renderCharacterPresetThumbnailFromCapture } = await import("../thumbnail/character-part-preset-thumbnail");
    return await renderCharacterPresetThumbnailFromCapture(capture, vrm, parts);
  } catch {
    return null;
  }
}
