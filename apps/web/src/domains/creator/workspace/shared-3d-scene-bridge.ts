import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";
import {
  parseStudioShared3dHeldArtwork,
  type StudioShared3dHeldArtwork,
} from "../contracts/studio-shared-3d-stage-collection-normalize";
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { sha256HexPortable } from "../studio-sha256";
import {
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
  parseStudioShared3dCharacterStageTransform,
  studioShared3dCharacterStageTransformHash,
  studioShared3dCharacterWorldTransform,
} from "./shared-3d-scene-runtime";
import type { StudioVrmLinkedAppearanceProjectionPlan } from "../vrm/studio-vrm-linked-appearance-projection-plan";
import {
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
  type StudioVrmSceneDocument,
  type StudioVrmVec3,
} from "../vrm/studio-vrm-scene-document";
import { inspectStudioShared3dCharacterCompatibility } from "./studio-3d-character-compatibility-inspection";

export { inspectStudioShared3dCharacterCompatibility };

/**
 * A page may contain many raster layers, but loading every linked avatar into one WebGL scene can
 * exhaust mobile GPU memory. The bridge therefore admits a small, deterministic foreground cast.
 */
export const STUDIO_SHARED_3D_MAX_CHARACTERS = 12;

export const STUDIO_SHARED_3D_SCENE_SESSION_KIND =
  "toonstudio.shared-3d-scene-session" as const;
export const STUDIO_SHARED_3D_SCENE_SESSION_VERSION = 2 as const;

export {
  STUDIO_SHARED_3D_CHARACTER_SHADOW_LOCAL_BOUNDS,
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
  createStudioShared3dCharacterShadowEntity,
  inspectStudioShared3dCaptureReadiness,
  parseStudioShared3dCharacterStageTransform,
  studioShared3dCharacterStageTransformHash,
  studioShared3dCharacterWorldTransform,
} from "./shared-3d-scene-runtime";

export interface StudioShared3dCharacterInput {
  readonly locked?: boolean;
  readonly elementId: string;
  readonly label?: string;
  readonly scene: StudioVrmSceneDocument;
  /** Optional Shot/Stage-local root placement. Model, pose and appearance remain source-owned. */
  readonly stageTransform?: StudioShared3dCharacterStageTransform;
  readonly stageId?: string;
  readonly heldArtwork?: StudioShared3dHeldArtwork | null;
}

export interface StudioShared3dElementSource {
  readonly locked?: boolean;
  readonly id: string;
  readonly type: string;
  readonly name?: string;
  readonly groupId?: string;
  readonly hidden?: boolean;
  readonly vrmScene?: StudioVrmSceneDocument;
}

export interface StudioShared3dPreviewOmission {
  readonly code:
    | "avatar-forge"
    | "costume"
    | "mannequin-material"
    | "physics"
    | "props"
    | "rig-constraints"
    | "scene-props"
    | "surface-paint"
    | "wardrobe";
  readonly label: string;
}

export interface StudioShared3dCharacterCompatibility {
  /** Character documents are linked, never converted into the background schema. */
  readonly roundTrip: "source-authority-preserved";
  readonly supportedPreview: readonly string[];
  /** Pure exact-projection requirements; runtime support remains gated by previewOmissions. */
  readonly appearanceProjection: StudioVrmLinkedAppearanceProjectionPlan;
  /** These fields remain byte-safe in the source VRM document but are not rendered by this slice. */
  readonly previewOmissions: readonly StudioShared3dPreviewOmission[];
}

export type StudioShared3dCharacterSource = {
  readonly locked?: boolean;
  readonly elementId: string;
  /** SHA-256 of the complete canonical VRM scene document. */
  readonly sourceHash: `sha256:${string}`;
  /** Changes only when the linked VRM model identity changes, not for pose or stage placement. */
  readonly modelRuntimeKey: string;
  /** Runtime-only content revision identity; never persisted as an attachment or project key. */
  readonly runtimeKey: string;
  /** Optimistic generation for the effective Stage-local placement only. */
  readonly placementHash: `sha256:${string}`;
  readonly placementAuthority: "source-authority" | "stage-override";
  readonly stageTransform: StudioShared3dCharacterStageTransform;
  readonly stageId?: string;
  readonly heldArtwork?: StudioShared3dHeldArtwork | null;
  readonly label: string;
  readonly scene: StudioVrmSceneDocument;
  readonly compatibility: StudioShared3dCharacterCompatibility;
} & import("../scene-3d/core-runtime/studio-team-vrm-cut-assets").TeamCutCharacterRuntime;

export type StudioShared3dCharacterRuntimeStatus =
  | "loading"
  | "ready"
  | "unavailable";

export interface StudioShared3dCaptureReadiness {
  readonly phase: "loading" | "ready" | "unavailable";
  /** Full-fidelity characters that may be baked and whose source raster may then be hidden. */
  readonly capturableElementIds: readonly string[];
  /** Visible in the stage, but excluded from capture because this slice cannot render every field. */
  readonly previewOnlyElementIds: readonly string[];
}

export interface StudioShared3dSceneSession {
  readonly kind: typeof STUDIO_SHARED_3D_SCENE_SESSION_KIND;
  readonly version: typeof STUDIO_SHARED_3D_SCENE_SESSION_VERSION;
  /**
   * The background editor owns camera, lights, environment and background objects. Each entry
   * below keeps its own canonical VRM authority for model, pose and expression data.
   */
  readonly authority: "background-stage-with-linked-character-sources";
  readonly characters: readonly StudioShared3dCharacterSource[];
  readonly omittedCharacterCount: number;
  readonly enteringElementId?: string;
  readonly enteringCast?: StudioCharacterStageCast;
  readonly castBlocked?: boolean;
}

export interface StudioShared3dCharacterWorldTransform {
  readonly position: StudioVrmVec3;
  readonly rotation: StudioVrmVec3;
  readonly scale: StudioVrmVec3;
}

export interface StudioShared3dCharacterStageTransform {
  readonly position: StudioVrmVec3;
  /** Character-root yaw in canonical radians. */
  readonly rotationY: number;
}

export interface StudioShared3dCharacterTransformUpdateRequest {
  readonly elementId: string;
  /** Optimistic-concurrency token from the currently rendered shared-scene session. */
  readonly expectedRuntimeKey: string;
  /** Prevents an old panel from overwriting a newer placement without reloading the model. */
  readonly expectedPlacementHash?: `sha256:${string}`;
  readonly transform: StudioShared3dCharacterStageTransform;
}

export interface StudioShared3dCharacterTransformReceipt {
  readonly kind: typeof STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND;
  readonly version: typeof STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION;
  readonly elementId: string;
  readonly beforeSourceHash: `sha256:${string}`;
  readonly afterSourceHash: `sha256:${string}`;
  readonly beforeRuntimeKey: string;
  readonly afterRuntimeKey: string;
  readonly authority?: "source-authority" | "stage-override";
  readonly stageId?: string;
  readonly beforePlacementHash?: `sha256:${string}`;
  readonly afterPlacementHash?: `sha256:${string}`;
  readonly transform: StudioShared3dCharacterStageTransform;
}

export type StudioShared3dCharacterTransformCommitResult =
  | {
      readonly ok: true;
      readonly changed: boolean;
      readonly receipt: StudioShared3dCharacterTransformReceipt;
    }
  | {
      readonly ok: false;
      readonly code:
        | "invalid-request"
        | "locked-source"
        | "missing-source"
        | "stale-source"
        | "commit-rejected";
      readonly message: string;
    };

export type StudioShared3dCharacterTransformCommitHandler = (
  request: StudioShared3dCharacterTransformUpdateRequest,
) => StudioShared3dCharacterTransformCommitResult;

export interface StudioShared3dSourceLayer {
  readonly id: string;
  readonly type: string;
  readonly vrmScene?: StudioVrmSceneDocument;
  readonly hidden?: boolean;
}

export type StudioShared3dSourceLayerVisibilityErrorCode =
  | "captureReceiptInvalid"
  | "capturedLayerChanged";

export type StudioShared3dSourceLayerVisibilityPlan<T extends StudioShared3dSourceLayer> =
  | {
      readonly ok: true;
      readonly nextElements: readonly T[];
      readonly hiddenElementIds: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: StudioShared3dSourceLayerVisibilityErrorCode;
      readonly params?: Readonly<Record<string, string>>;
    };

export type StudioShared3dCharacterTransformPlan<T extends StudioShared3dSourceLayer> =
  | {
      readonly ok: true;
      readonly changed: boolean;
      readonly nextElements: readonly T[];
      readonly receipt: StudioShared3dCharacterTransformReceipt;
    }
  | Exclude<StudioShared3dCharacterTransformCommitResult, { readonly ok: true }>;

const SAFE_ELEMENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/u;
const FORBIDDEN_IDS = new Set(["__proto__", "constructor", "prototype"]);

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      codePoint <= 0x1f ||
      (codePoint >= 0x7f && codePoint <= 0x9f) ||
      (codePoint >= 0x202a && codePoint <= 0x202e) ||
      (codePoint >= 0x2066 && codePoint <= 0x2069)
    ) return true;
  }
  return false;
}

function safeElementId(value: unknown): string | null {
  if (typeof value !== "string" || containsControlCharacter(value)) return null;
  if (!SAFE_ELEMENT_ID_PATTERN.test(value) || FORBIDDEN_IDS.has(value.toLowerCase())) return null;
  return value;
}

function safeLabel(value: unknown, fallback: string): string {
  if (typeof value !== "string" || containsControlCharacter(value)) return fallback;
  const normalized = value.replace(/\s+/gu, " ").trim();
  return normalized ? Array.from(normalized).slice(0, 80).join("") : fallback;
}

function canonicalScene(scene: unknown): StudioVrmSceneDocument | null {
  const serialized = serializeStudioVrmSceneDocument(scene);
  return serialized ? parseStudioVrmSceneDocument(serialized) : null;
}

function sha256Text(value: string): `sha256:${string}` {
  return `sha256:${sha256HexPortable(new TextEncoder().encode(value))}`;
}

/**
 * Creates a bounded, runtime-only composition. It deliberately retains canonical VRM documents
 * instead of projecting them into BG3D model nodes, so opening and closing the combined stage
 * cannot silently lose a pose, expression, attachment hash, or future VRM field.
 */
export function createStudioShared3dSceneSession(
  inputs: readonly StudioShared3dCharacterInput[],
): StudioShared3dSceneSession {
  const seen = new Set<string>();
  const occupied = new Set<string>();
  const characters: StudioShared3dCharacterSource[] = [];
  let validInputCount = 0;

  for (const input of inputs) {
    const elementId = safeElementId(input?.elementId);
    const scene = canonicalScene(input?.scene);
    const explicitStageTransform = input?.stageTransform === undefined
      ? null
      : parseStudioShared3dCharacterStageTransform(input.stageTransform);
    const stageId = input?.stageId === undefined ? null : safeElementId(input.stageId);
    const rawHeld = input?.heldArtwork;
    const heldArtwork = rawHeld == null ? rawHeld : parseStudioShared3dHeldArtwork(rawHeld);
    if (
      !elementId
      || !scene
      || seen.has(elementId)
      || (input?.stageTransform !== undefined && !explicitStageTransform)
      || (input?.stageId !== undefined && !stageId)
    ) continue;
    validInputCount += 1;
    seen.add(elementId);
    if (rawHeld != null && (!heldArtwork || occupied.has(heldArtwork.propNodeId))) continue;
    if (characters.length >= STUDIO_SHARED_3D_MAX_CHARACTERS) continue;
    const canonicalJson = serializeStudioVrmSceneDocument(scene);
    if (!canonicalJson) continue;
    const sourceHash = sha256Text(canonicalJson);
    const modelHash = sha256Text(JSON.stringify(scene.model));
    if (heldArtwork) occupied.add(heldArtwork.propNodeId);
    const sourceWorld = studioShared3dCharacterWorldTransform(scene);
    const stageTransform = explicitStageTransform ?? Object.freeze({
      position: sourceWorld.position,
      rotationY: sourceWorld.rotation[1],
    });
    characters.push(Object.freeze({
      elementId,
      ...(input.locked ? { locked: true } : {}),
      sourceHash,
      modelRuntimeKey: `${elementId}:${modelHash}`,
      runtimeKey: `${elementId}:${sourceHash}`,
      placementHash: studioShared3dCharacterStageTransformHash(stageTransform),
      placementAuthority: explicitStageTransform
        ? "stage-override" as const
        : "source-authority" as const,
      stageTransform,
      ...(heldArtwork !== undefined ? { heldArtwork } : {}),
      ...(stageId ? { stageId } : {}),
      label: safeLabel(input.label, scene.model.name || "3D 캐릭터"),
      scene,
      compatibility: inspectStudioShared3dCharacterCompatibility(scene),
    }));
  }

  return Object.freeze({
    kind: STUDIO_SHARED_3D_SCENE_SESSION_KIND,
    version: STUDIO_SHARED_3D_SCENE_SESSION_VERSION,
    authority: "background-stage-with-linked-character-sources",
    characters: Object.freeze(characters),
    omittedCharacterCount: Math.max(0, validInputCount - characters.length),
  });
}

/** Selects only live VRM image authorities from the active Studio page. */
export function createStudioShared3dSceneSessionFromElements(
  elements: readonly StudioShared3dElementSource[],
  options?: {
    readonly stageId?: string;
    readonly placements?: ReadonlyMap<string, StudioShared3dCharacterStageTransform>;
  },
): StudioShared3dSceneSession {
  return createStudioShared3dSceneSession(elements.flatMap((element) =>
    element.type === "image" && element.vrmScene
      ? [{
          elementId: element.id,
          locked: element.locked,
          label: element.name || element.vrmScene.model.name,
          scene: element.vrmScene,
          ...(options?.placements?.has(element.id)
            ? { stageTransform: options.placements.get(element.id)! }
            : {}),
          ...(options?.stageId ? { stageId: options.stageId } : {}),
        }]
      : [],
  ));
}

/**
 * Unlinked/new Stage drafts may preview only sources that are actually visible on the canvas.
 * A layer inside a hidden folder is hidden even when its own `hidden` flag is false.
 */
export function selectStudioShared3dVisibleSceneElements<
  T extends StudioShared3dElementSource,
>(elements: readonly T[], groups: LayerGroup[]): readonly T[] {
  return elements.filter((element) => !isEffectivelyHidden(element, groups));
}

/**
 * Non-destructive 2D handoff after a successful shared capture. Every receipt id must still point
 * to one unlocked canonical VRM image. Any stale, duplicate, unavailable or malformed source makes
 * the whole plan fail without hiding a single layer.
 */
export function planStudioShared3dCapturedSourceLayerVisibility<
  T extends StudioShared3dSourceLayer,
>(input: {
  readonly elements: readonly T[];
  readonly capturedElementIds: readonly string[];
  readonly isLocked: (element: T) => boolean;
  /** Exact receipt-owned sources already hidden by another Stage need no visibility mutation. */
  readonly reusableHiddenElementIds?: ReadonlySet<string>;
}): StudioShared3dSourceLayerVisibilityPlan<T> {
  const { elements, capturedElementIds, isLocked, reusableHiddenElementIds } = input;
  if (
    capturedElementIds.length > STUDIO_SHARED_3D_MAX_CHARACTERS ||
    new Set(capturedElementIds).size !== capturedElementIds.length ||
    capturedElementIds.some((id) => !safeElementId(id))
  ) {
    return Object.freeze({ ok: false as const, code: "captureReceiptInvalid" as const });
  }

  const captured = new Set(capturedElementIds);
  for (const id of captured) {
    const matches = elements.filter((element) => element.id === id);
    const source = matches[0];
    if (
      matches.length !== 1 ||
      !source ||
      source.type !== "image" ||
      !source.vrmScene ||
      !canonicalScene(source.vrmScene) ||
      (
        isLocked(source)
        && !(source.hidden === true && reusableHiddenElementIds?.has(id))
      )
    ) {
      return Object.freeze({ ok: false as const, code: "capturedLayerChanged" as const });
    }
  }

  const hiddenElementIds: string[] = [];
  const nextElements = elements.map((element) => {
    if (!captured.has(element.id) || element.hidden === true) return element;
    hiddenElementIds.push(element.id);
    return { ...element, hidden: true };
  });
  return Object.freeze({
    ok: true as const,
    nextElements: Object.freeze(nextElements),
    hiddenElementIds: Object.freeze(hiddenElementIds),
  });
}

function invalidTransformRequest(
  message: string,
): StudioShared3dCharacterTransformPlan<never> {
  return Object.freeze({
    ok: false as const,
    code: "invalid-request" as const,
    message,
  });
}

/**
 * Plans one source-authority writeback for a character moved inside the shared BG3D stage.
 *
 * The optimistic runtime key binds the edit to the exact canonical scene shown to the user. Only
 * root X/Z, the historical vertical root and character yaw are replaced; pose bones, expressions,
 * Avatar Forge, wardrobe, props, surface paint, physics and model provenance remain byte-stable.
 */
export function planStudioShared3dCharacterTransformUpdate<
  T extends StudioShared3dSourceLayer,
>(input: {
  readonly elements: readonly T[];
  readonly request: StudioShared3dCharacterTransformUpdateRequest;
  readonly isLocked: (element: T) => boolean;
}): StudioShared3dCharacterTransformPlan<T> {
  const { elements, request, isLocked } = input;
  const elementId = safeElementId(request?.elementId);
  if (
    !elementId
    || typeof request?.expectedRuntimeKey !== "string"
    || request.expectedRuntimeKey.length === 0
    || request.expectedRuntimeKey.length > 256
    || !request.transform
    || !parseStudioShared3dCharacterStageTransform(request.transform)
  ) {
    return invalidTransformRequest(
      "캐릭터 위치·높이·방향 값이 안전 범위를 벗어나 원본을 바꾸지 않았어요.",
    );
  }

  const matches = elements.filter((element) => element.id === elementId);
  const sourceElement = matches[0];
  if (
    matches.length !== 1
    || !sourceElement
    || sourceElement.type !== "image"
    || !sourceElement.vrmScene
  ) {
    return Object.freeze({
      ok: false as const,
      code: "missing-source" as const,
      message: "연결된 캐릭터 원본 레이어를 정확히 찾지 못해 배치를 적용하지 않았어요.",
    });
  }
  if (isLocked(sourceElement)) {
    return Object.freeze({
      ok: false as const,
      code: "locked-source" as const,
      message: "캐릭터 원본 레이어가 잠겨 있어 배치를 바꾸지 않았어요. 레이어 잠금을 먼저 해제해 주세요.",
    });
  }

  const beforeScene = canonicalScene(sourceElement.vrmScene);
  if (!beforeScene) {
    return Object.freeze({
      ok: false as const,
      code: "missing-source" as const,
      message: "캐릭터 원본 문서를 검증하지 못해 배치를 적용하지 않았어요.",
    });
  }
  const beforeSession = createStudioShared3dSceneSession([
    { elementId, scene: beforeScene },
  ]);
  const beforeSource = beforeSession.characters[0];
  if (!beforeSource || beforeSource.runtimeKey !== request.expectedRuntimeKey) {
    return Object.freeze({
      ok: false as const,
      code: "stale-source" as const,
      message: "캐릭터 원본이 미리보기 이후 바뀌어 오래된 배치를 적용하지 않았어요. 현재 값을 다시 확인해 주세요.",
    });
  }
  if (
    request.expectedPlacementHash !== undefined
    && request.expectedPlacementHash !== beforeSource.placementHash
  ) {
    return Object.freeze({
      ok: false as const,
      code: "stale-source" as const,
      message: "캐릭터 배치가 미리보기 이후 바뀌어 오래된 값을 적용하지 않았어요. 현재 값을 다시 확인해 주세요.",
    });
  }

  const parsedTransform = parseStudioShared3dCharacterStageTransform(request.transform)!;
  const [x, y, z] = parsedTransform.position;
  const afterScene = canonicalScene({
    ...beforeScene,
    pose: {
      ...beforeScene.pose,
      yOffset: y,
      bodyRotationY: parsedTransform.rotationY,
      translations: {
        ...beforeScene.pose.translations,
        root: [x, 0, z],
      },
    },
  });
  if (!afterScene) {
    return invalidTransformRequest(
      "캐릭터 배치 결과를 검증하지 못해 원본을 바꾸지 않았어요.",
    );
  }
  const afterSession = createStudioShared3dSceneSession([
    { elementId, scene: afterScene },
  ]);
  const afterSource = afterSession.characters[0];
  if (!afterSource) {
    return invalidTransformRequest(
      "캐릭터 배치 결과의 원본 연결 정보를 만들지 못했어요.",
    );
  }
  const transform: StudioShared3dCharacterStageTransform = Object.freeze({
    position: Object.freeze([
      afterScene.pose.translations.root[0],
      afterScene.pose.yOffset,
      afterScene.pose.translations.root[2],
    ]) as StudioVrmVec3,
    rotationY: afterScene.pose.bodyRotationY,
  });
  const receipt: StudioShared3dCharacterTransformReceipt = Object.freeze({
    kind: STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
    version: STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
    elementId,
    beforeSourceHash: beforeSource.sourceHash,
    afterSourceHash: afterSource.sourceHash,
    beforeRuntimeKey: beforeSource.runtimeKey,
    afterRuntimeKey: afterSource.runtimeKey,
    authority: "source-authority" as const,
    beforePlacementHash: beforeSource.placementHash,
    afterPlacementHash: studioShared3dCharacterStageTransformHash(transform),
    transform,
  });
  const changed = beforeSource.sourceHash !== afterSource.sourceHash;
  if (!changed) {
    return Object.freeze({
      ok: true as const,
      changed: false,
      nextElements: elements,
      receipt,
    });
  }

  const nextElements = elements.map((element): T =>
    element === sourceElement
      ? ({ ...element, vrmScene: afterScene } as T)
      : element,
  );
  return Object.freeze({
    ok: true as const,
    changed: true,
    nextElements: Object.freeze(nextElements),
    receipt,
  });
}
