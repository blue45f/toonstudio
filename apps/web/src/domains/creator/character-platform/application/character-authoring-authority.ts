import { studioHumanoidBonesForScope } from "../../vrm/humanoid-bones";
import {
  validateCharacterDocumentV3,
  type CharacterDeformationLayerV3,
  type CharacterDocumentV3,
  type CharacterMaterialOverrideV3,
  type CharacterSemanticOutputRecipeV3,
} from "../document/character-document-document";

import { markCharacterGroomTopology, type CharacterGroomDocument } from "../groom/character-groom-document";
import { operationSections, reuseCharacterRenderInputs, sameValue } from "./character-authoring-sections";
import type { CharacterLinkedLayerDocument } from "../linked-layer/character-linked-layer";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";
import {
  markCharacterSurfaceInkTopology,
  type CharacterSurfaceInkDocument,
} from "../surface-ink/character-surface-ink";
import {
  markCharacterGeometryStrokeTopology,
  type CharacterGeometryStrokeDocument,
} from "../surface-ink/character-geometry-stroke";
import type {
  CharacterCameraShotV2,
  CharacterRecipeSlotKindV2,
  CharacterSlotSelectionV2,
} from "../document/character-document";

export type CharacterAuthoringCommandSource =
  | "user"
  | "ai-recommendation"
  | "photo-pose"
  | "webcam"
  | "worker"
  | "migration"
  | "system";

export type CharacterAuthoringOperation =
  | {
      readonly kind: "restore-document";
      readonly document: CharacterDocumentV3;
    }
  | {
      readonly kind: "sync-compatibility-projection";
      readonly projection: CharacterDocumentV3;
      readonly sourceFingerprint: string;
      readonly previousProjection?: CharacterDocumentV3;
    }
  | {
      readonly kind: "set-slot";
      readonly slot: CharacterRecipeSlotKindV2;
      readonly selection: CharacterSlotSelectionV2 | null;
    }
  | {
      readonly kind: "set-accessories";
      readonly selections: readonly CharacterSlotSelectionV2[];
    }
  | {
      readonly kind: "set-hand-pose";
      readonly side: "left" | "right";
      readonly selection: CharacterSlotSelectionV2 | null;
    }
  | {
      readonly kind: "set-color";
      readonly target: string;
      readonly color: string | null;
    }
  | {
      readonly kind: "upsert-deformation-layer";
      readonly layer: CharacterDeformationLayerV3;
    }
  | {
      readonly kind: "remove-deformation-layer";
      readonly layerId: string;
    }
  | {
      readonly kind: "replace-groom";
      readonly groom: CharacterGroomDocument;
    }
  | {
      readonly kind: "set-pose";
      readonly pose: CharacterPoseDocumentV3;
    }
  | {
      readonly kind: "replace-surface-ink";
      readonly surfaceInk: CharacterSurfaceInkDocument;
    }
  | {
      readonly kind: "replace-geometry-strokes";
      readonly geometryStrokes: CharacterGeometryStrokeDocument;
    }
  | {
      readonly kind: "upsert-linked-layer";
      readonly layer: CharacterLinkedLayerDocument;
    }
  | {
      readonly kind: "remove-linked-layer";
      readonly linkedLayerId: string;
    }
  | {
      readonly kind: "set-output";
      readonly output: CharacterSemanticOutputRecipeV3;
    }
  | {
      readonly kind: "set-material-overrides";
      readonly overrides: readonly CharacterMaterialOverrideV3[];
    }
  | {
      readonly kind: "upsert-camera-shot";
      readonly shot: CharacterCameraShotV2;
      readonly activate?: boolean;
    };

export interface CharacterAuthoringCommand {
  readonly commandId: string;
  readonly label: string;
  readonly source: CharacterAuthoringCommandSource;
  readonly expectedDocumentId: string;
  readonly expectedRevision: number;
  readonly operations: readonly CharacterAuthoringOperation[];
  readonly committedAt?: string;
}

export interface CharacterAuthoringReceipt {
  readonly status: "applied" | "noop" | "stale" | "invalid";
  readonly commandId: string;
  readonly label: string;
  readonly beforeRevision: number;
  readonly afterRevision: number;
  readonly changedSections: readonly string[];
  readonly committedAt: string | null;
  readonly reason: string | null;
}

export interface CharacterAuthoringDispatchResult {
  readonly document: CharacterDocumentV3;
  readonly receipt: CharacterAuthoringReceipt;
}

export interface CharacterAuthoringAuthoritySnapshot {
  readonly document: CharacterDocumentV3;
  readonly previewDocument: CharacterDocumentV3 | null;
  readonly previewCommandId: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly redoLabel: string | null;
  readonly historyLength: number;
  readonly recentLabels: readonly string[];
}

export interface CharacterAuthoringJobToken {
  readonly jobId: string;
  readonly documentId: string;
  readonly baseRevision: number;
  readonly startedAt: number;
}

/** 현재 편집 세션의 화면 설정만 동일한 사용자 명령과 함께 되돌린다. 원고에는 직렬화하지 않는다. */
export interface CharacterAuthoringSessionEdit {
  readonly apply: () => void;
  readonly undo: () => void;
}

interface HistoryEntry {
  readonly sessionEdit?: CharacterAuthoringSessionEdit;
  readonly command: CharacterAuthoringCommand;
  readonly before: CharacterDocumentV3;
  readonly after: CharacterDocumentV3;
  readonly receipt: CharacterAuthoringReceipt;
}

interface PreviewState {
  readonly command: CharacterAuthoringCommand;
  readonly base: CharacterDocumentV3;
  readonly candidate: CharacterDocumentV3;
}

const COMMAND_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,255}$/u;

function replaceAtId<T>(
  values: readonly T[],
  idOf: (value: T) => string,
  next: T,
): readonly T[] {
  const id = idOf(next);
  const index = values.findIndex((value) => idOf(value) === id);
  return Object.freeze(index < 0
    ? [...values, next]
    : values.map((value, position) => position === index ? next : value));
}

const COMPATIBILITY_DEFORMATION_KINDS = new Set<CharacterDeformationLayerV3["kind"]>([
  "semantic-morph",
  "proportion",
  "control-cage",
]);

function mergeRecordDelta<T>(
  current: Readonly<Record<string, T>>,
  previous: Readonly<Record<string, T>>,
  next: Readonly<Record<string, T>>,
): Readonly<Record<string, T>> {
  const merged = { ...current };
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (sameValue(previous[key], next[key])) continue;
    if (Object.hasOwn(next, key)) merged[key] = next[key];
    else delete merged[key];
  }
  return merged;
}

function mergeProjectionDelta(
  current: CharacterDocumentV3,
  previous: CharacterDocumentV3,
  next: CharacterDocumentV3,
): CharacterDocumentV3 {
  const changed = <T,>(before: T, after: T, original: T): T => sameValue(before, after) ? original : after;
  const topology = changed(previous.topology, next.topology, current.topology);
  const topologyChanged = topology.revision !== current.topology.revision;
  const layerMap = (document: CharacterDocumentV3) => Object.fromEntries(
    document.deformation.layers.map((layer) => [layer.layerId, layer]),
  );
  const deformation = Object.values(mergeRecordDelta(layerMap(current), layerMap(previous), layerMap(next)));
  const surfaceInk = changed(previous.surfaceInk, next.surfaceInk, current.surfaceInk);
  const poseChanged = previous.pose.poseId !== next.pose.poseId;
  // 전신 카드와 실행 취소는 적용한 손의 출처를 복원한다. 직접 편집은 손가락이 바뀐 쪽만 해제한다.
  const presetHands = next.pose.presetHands ?? current.pose.presetHands?.filter(side =>
    studioHumanoidBonesForScope(`${side}-hand`).every(name =>
      name === `${side}Hand` || sameValue(previous.pose.bones[name], next.pose.bones[name])),
  );
  // 의상과 눈 하이라이트는 호환 화면에서 값이 바뀐 경우만 갱신하고 지운 필드는 생략한다.
  const { garments: currentGarments, eyeHighlight: currentHighlight, ...look } = current.look;
  const garments = changed(previous.look.garments, next.look.garments, currentGarments);
  const eyeHighlight = changed(previous.look.eyeHighlight, next.look.eyeHighlight, currentHighlight);
  return {
    ...current,
    model: changed(previous.model, next.model, current.model),
    compatibility: changed(previous.compatibility, next.compatibility, current.compatibility),
    topology,
    recipe: {
      ...current.recipe,
      slots: mergeRecordDelta(current.recipe.slots, previous.recipe.slots, next.recipe.slots),
      accessories: changed(previous.recipe.accessories, next.recipe.accessories, current.recipe.accessories),
      handPose: mergeRecordDelta(current.recipe.handPose, previous.recipe.handPose, next.recipe.handPose),
    },
    deformation: { layers: deformation },
    look: {
      ...look,
      colors: mergeRecordDelta(look.colors, previous.look.colors, next.look.colors),
      ...(garments ? { garments } : {}),
      ...(eyeHighlight ? { eyeHighlight } : {}),
    },
    expression: changed(previous.expression, next.expression, current.expression),
    pose: {
      ...(poseChanged ? next.pose : current.pose),
      ...(presetHands ? { presetHands } : {}),
      fixedControllers: current.pose.fixedControllers,
      contacts: current.pose.contacts,
      root: changed(previous.pose.root, next.pose.root, current.pose.root),
      bones: mergeRecordDelta(current.pose.bones, previous.pose.bones, next.pose.bones),
    },
    groom: topologyChanged ? markCharacterGroomTopology(current.groom, topology.revision) : current.groom,
    surfaceInk: topologyChanged ? markCharacterSurfaceInkTopology(surfaceInk, topology.revision) : surfaceInk,
    geometryStrokes: topologyChanged ? markCharacterGeometryStrokeTopology(current.geometryStrokes, topology.revision) : current.geometryStrokes,
    output: { ...current.output, transparent: changed(previous.output.transparent, next.output.transparent, current.output.transparent) },
  };
}

function mergeCompatibilityProjection(
  document: CharacterDocumentV3,
  projection: CharacterDocumentV3,
  sourceFingerprint: string,
  previousProjection?: CharacterDocumentV3,
): CharacterDocumentV3 {
  if (projection.documentId !== document.documentId) {
    throw new Error("호환 projection의 캐릭터 문서 ID가 현재 authority와 달라요.");
  }
  // 호환 화면에서 실제 바뀐 필드만 반영한다. 복원·undo로 바뀐 V3 값을
  // 아직 갱신되지 않은 런타임 projection 전체로 덮어쓰지 않는다.
  if (previousProjection) {
    const changes = mergeProjectionDelta(document, previousProjection, projection);
    const next = validateCharacterDocumentV3({
      ...changes,
      documentId: document.documentId,
      revision: document.revision,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      sourceReceipts: document.sourceReceipts,
    });
    if (operationSections(document, next).length === 0) return document;
    return {
      ...next,
      sourceReceipts: Object.freeze([
        ...document.sourceReceipts.filter((item) => item.kind !== "compatibility-projection"),
        { kind: "compatibility-projection", sourceFingerprint, sourceRevision: projection.revision },
      ]),
    };
  }
  const topologyChanged = projection.topology.revision !== document.topology.revision;
  const localDeformation = document.deformation.layers.filter((layer) =>
    !COMPATIBILITY_DEFORMATION_KINDS.has(layer.kind)
  );
  const projectedDeformation = projection.deformation.layers.filter((layer) =>
    COMPATIBILITY_DEFORMATION_KINDS.has(layer.kind)
  );
  const groom = topologyChanged
    ? markCharacterGroomTopology(document.groom, projection.topology.revision)
    : document.groom;
  const surfaceInk = topologyChanged
    ? markCharacterSurfaceInkTopology(projection.surfaceInk, projection.topology.revision)
    : projection.surfaceInk;
  const geometryStrokes = topologyChanged
    ? markCharacterGeometryStrokeTopology(document.geometryStrokes, projection.topology.revision)
    : document.geometryStrokes;
  const projectionReceipt = Object.freeze({
    kind: "compatibility-projection",
    sourceFingerprint,
    sourceRevision: projection.revision,
    topologyChanged,
  });
  return {
    ...document,
    model: projection.model,
    compatibility: projection.compatibility,
    topology: projection.topology,
    recipe: projection.recipe,
    deformation: {
      layers: Object.freeze([...projectedDeformation, ...localDeformation]),
    },
    groom,
    look: {
      colors: projection.look.colors,
      materialOverrides: document.look.materialOverrides,
      ...(projection.look.garments ? { garments: projection.look.garments } : {}),
      ...(projection.look.eyeHighlight ?? document.look.eyeHighlight ? { eyeHighlight: projection.look.eyeHighlight ?? document.look.eyeHighlight } : {}),
    },
    expression: projection.expression,
    pose: projection.pose,
    surfaceInk,
    geometryStrokes,
    camera: Object.keys(projection.camera.shots).length > 0
      ? projection.camera
      : document.camera,
    output: {
      ...document.output,
      transparent: projection.output.transparent,
    },
    sourceReceipts: Object.freeze([
      ...document.sourceReceipts.filter((receipt) => receipt.kind !== "compatibility-projection"),
      projectionReceipt,
    ]),
  };
}

function applyOperation(
  document: CharacterDocumentV3,
  operation: CharacterAuthoringOperation,
): CharacterDocumentV3 {
  switch (operation.kind) {
    case "restore-document": {
      if (operation.document.documentId !== document.documentId) {
        throw new Error("다른 캐릭터 문서의 백업을 복원할 수 없어요.");
      }
      // 과거 백업도 현재 문서의 새 편집이다. revision과 생성 시각은 명령 확정 경로가 소유한다.
      return { ...operation.document, createdAt: document.createdAt, revision: document.revision };
    }
    case "sync-compatibility-projection":
      return mergeCompatibilityProjection(document, operation.projection, operation.sourceFingerprint, operation.previousProjection);
    case "set-slot": {
      const slots = { ...document.recipe.slots };
      if (operation.selection === null) delete slots[operation.slot];
      else slots[operation.slot] = operation.selection;
      return { ...document, recipe: { ...document.recipe, slots } };
    }
    case "set-accessories":
      return {
        ...document,
        recipe: { ...document.recipe, accessories: Object.freeze([...operation.selections]) },
      };
    case "set-hand-pose": {
      const handPose = { ...document.recipe.handPose };
      if (operation.selection === null) delete handPose[operation.side];
      else handPose[operation.side] = operation.selection;
      return { ...document, recipe: { ...document.recipe, handPose } };
    }
    case "set-color":
      return {
        ...document,
        look: {
          ...document.look,
          colors: { ...document.look.colors, [operation.target]: operation.color },
        },
      };
    case "upsert-deformation-layer":
      return {
        ...document,
        deformation: {
          layers: replaceAtId(
            document.deformation.layers,
            (layer) => layer.layerId,
            operation.layer,
          ),
        },
      };
    case "remove-deformation-layer":
      return {
        ...document,
        deformation: {
          layers: Object.freeze(document.deformation.layers.filter((layer) =>
            layer.layerId !== operation.layerId
          )),
        },
      };
    case "replace-groom":
      return { ...document, groom: operation.groom };
    case "set-pose":
      return { ...document, pose: operation.pose };
    case "replace-surface-ink":
      return { ...document, surfaceInk: operation.surfaceInk };
    case "replace-geometry-strokes":
      return { ...document, geometryStrokes: operation.geometryStrokes };
    case "upsert-linked-layer":
      return {
        ...document,
        linkedLayers: replaceAtId(
          document.linkedLayers,
          (layer) => layer.linkedLayerId,
          operation.layer,
        ),
      };
    case "remove-linked-layer":
      return {
        ...document,
        linkedLayers: Object.freeze(document.linkedLayers.filter((layer) =>
          layer.linkedLayerId !== operation.linkedLayerId
        )),
      };
    case "set-output":
      return { ...document, output: operation.output };
    case "set-material-overrides":
      return {
        ...document,
        look: {
          ...document.look,
          materialOverrides: Object.freeze([...operation.overrides]),
        },
      };
    case "upsert-camera-shot": {
      const shots = { ...document.camera.shots, [operation.shot.id]: operation.shot };
      return {
        ...document,
        camera: {
          shots,
          activeShotId: operation.activate === true
            ? operation.shot.id
            : document.camera.activeShotId,
        },
      };
    }
  }
}

function receipt(input: {
  readonly command: CharacterAuthoringCommand;
  readonly status: CharacterAuthoringReceipt["status"];
  readonly beforeRevision: number;
  readonly afterRevision: number;
  readonly changedSections?: readonly string[];
  readonly committedAt?: string | null;
  readonly reason?: string | null;
}): CharacterAuthoringReceipt {
  return Object.freeze({
    status: input.status,
    commandId: input.command.commandId,
    label: input.command.label,
    beforeRevision: input.beforeRevision,
    afterRevision: input.afterRevision,
    changedSections: Object.freeze([...(input.changedSections ?? [])]),
    committedAt: input.committedAt ?? null,
    reason: input.reason ?? null,
  });
}

function validateCommand(command: CharacterAuthoringCommand): string | null {
  if (!COMMAND_ID.test(command.commandId)) return "명령 ID 형식이 올바르지 않아요.";
  if (command.label.trim().length === 0 || command.label.length > 160) return "명령 이름은 1~160자여야 해요.";
  if (!COMMAND_ID.test(command.expectedDocumentId)) return "대상 문서 ID 형식이 올바르지 않아요.";
  if (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) return "기준 revision이 올바르지 않아요.";
  if (!Array.isArray(command.operations) || command.operations.length < 1 || command.operations.length > 512) {
    return "명령에는 1~512개의 작업이 필요해요.";
  }
  return null;
}

function applyWithoutCommit(
  document: CharacterDocumentV3,
  command: CharacterAuthoringCommand,
): CharacterAuthoringDispatchResult {
  const validationError = validateCommand(command);
  if (validationError) {
    return {
      document,
      receipt: receipt({
        command,
        status: "invalid",
        beforeRevision: document.revision,
        afterRevision: document.revision,
        reason: validationError,
      }),
    };
  }
  if (command.expectedDocumentId !== document.documentId
    || command.expectedRevision !== document.revision) {
    return {
      document,
      receipt: receipt({
        command,
        status: "stale",
        beforeRevision: document.revision,
        afterRevision: document.revision,
        reason: "문서가 명령 생성 이후 변경됐어요.",
      }),
    };
  }
  try {
    let candidate = document;
    for (const operation of command.operations) candidate = applyOperation(candidate, operation);
    candidate = validateCharacterDocumentV3({
      ...candidate,
      revision: document.revision,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    });
    const changedSections = operationSections(document, candidate);
    if (changedSections.length === 0) {
      return {
        document,
        receipt: receipt({
          command,
          status: "noop",
          beforeRevision: document.revision,
          afterRevision: document.revision,
          reason: "변경할 값이 없어요.",
        }),
      };
    }
    return {
      document: candidate,
      receipt: receipt({
        command,
        status: "applied",
        beforeRevision: document.revision,
        afterRevision: document.revision,
        changedSections,
      }),
    };
  } catch (error) {
    return {
      document,
      receipt: receipt({
        command,
        status: "invalid",
        beforeRevision: document.revision,
        afterRevision: document.revision,
        reason: error instanceof Error ? error.message : "캐릭터 명령을 적용하지 못했어요.",
      }),
    };
  }
}

export function dispatchCharacterAuthoringCommand(
  document: CharacterDocumentV3,
  command: CharacterAuthoringCommand,
): CharacterAuthoringDispatchResult {
  const staged = applyWithoutCommit(document, command);
  if (staged.receipt.status !== "applied") return staged;
  const committedAt = command.committedAt ?? new Date().toISOString();
  const committed = validateCharacterDocumentV3({
    ...staged.document,
    revision: document.revision + 1,
    createdAt: document.createdAt,
    updatedAt: committedAt,
  });
  return {
    document: committed,
    receipt: receipt({
      command,
      status: "applied",
      beforeRevision: document.revision,
      afterRevision: committed.revision,
      changedSections: staged.receipt.changedSections,
      committedAt,
    }),
  };
}

export class CharacterAuthoringAuthority {
  #document: CharacterDocumentV3;
  #documentSession = {};
  #undo: HistoryEntry[] = [];
  #redo: HistoryEntry[] = [];
  #preview: PreviewState | null = null;
  #listeners = new Set<() => void>();
  readonly #maxEntries: number;
  #snapshot: CharacterAuthoringAuthoritySnapshot;

  constructor(document: CharacterDocumentV3, options: { readonly maxEntries?: number } = {}) {
    this.#document = validateCharacterDocumentV3(document);
    this.#maxEntries = Math.min(500, Math.max(1, Math.floor(options.maxEntries ?? 120)));
    this.#snapshot = this.#createSnapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #createSnapshot(): CharacterAuthoringAuthoritySnapshot {
    return Object.freeze({
      document: this.#document,
      previewDocument: this.#preview?.candidate ?? null,
      previewCommandId: this.#preview?.command.commandId ?? null,
      canUndo: this.#undo.length > 0,
      canRedo: this.#redo.length > 0,
      redoLabel: this.#redo.at(-1)?.command.label ?? null,
      historyLength: this.#undo.length,
      recentLabels: Object.freeze(this.#undo.slice(-5).reverse().map((entry) => entry.command.label)),
    });
  }

  #emit(): void {
    this.#snapshot = this.#createSnapshot();
    for (const listener of this.#listeners) listener();
  }

  getSnapshot = (): CharacterAuthoringAuthoritySnapshot => this.#snapshot;

  /** 같은 원고를 다시 열어도 이전 편집 세션의 임시 선택은 이어받지 않는다. */
  get documentSession(): object { return this.#documentSession; }

  replaceDocument(
    document: CharacterDocumentV3,
    options: { readonly clearHistory?: boolean } = {},
  ): void {
    const validated = validateCharacterDocumentV3(document);
    if (validated.documentId !== this.#document.documentId) {
      throw new Error("다른 캐릭터 문서로 authority를 교체할 수 없어요.");
    }
    this.#document = validated;
    this.#preview = null;
    if (options.clearHistory !== false) {
      this.#documentSession = {};
      this.#undo = [];
      this.#redo = [];
    }
    this.#emit();
  }

  dispatch(command: CharacterAuthoringCommand, sessionEdit?: CharacterAuthoringSessionEdit): CharacterAuthoringReceipt {
    if (this.#preview) {
      return receipt({
        command,
        status: "invalid",
        beforeRevision: this.#document.revision,
        afterRevision: this.#document.revision,
        reason: "미리보기를 확정하거나 취소한 뒤 다른 명령을 적용할 수 있어요.",
      });
    }
    const result = dispatchCharacterAuthoringCommand(this.#document, command);
    if (result.receipt.status !== "applied" && !(sessionEdit && result.receipt.status === "noop")) return result.receipt;
    const after = reuseCharacterRenderInputs(this.#document, result.document, result.receipt.changedSections);
    const entry: HistoryEntry = Object.freeze({
      command,
      before: this.#document,
      after,
      sessionEdit,
      receipt: result.receipt,
    });
    sessionEdit?.apply();
    this.#document = after;
    this.#undo.push(entry);
    if (this.#undo.length > this.#maxEntries) this.#undo.splice(0, this.#undo.length - this.#maxEntries);
    this.#redo = [];
    this.#emit();
    return result.receipt;
  }

  beginPreview(command: CharacterAuthoringCommand, updateOwn = false): CharacterAuthoringReceipt {
    const updating = updateOwn && this.#preview?.command.commandId === command.commandId;
    if (this.#preview && !updating) {
      return receipt({
        command,
        status: "invalid",
        beforeRevision: this.#document.revision,
        afterRevision: this.#document.revision,
        reason: "이미 다른 미리보기가 열려 있어요.",
      });
    }
    const staged = applyWithoutCommit(this.#document, command);
    if (staged.receipt.status !== "applied" && !(updating && staged.receipt.status === "noop")) return staged.receipt;
    const candidate = reuseCharacterRenderInputs(this.#document, staged.document, staged.receipt.changedSections);
    this.#preview = Object.freeze({ command, base: this.#document, candidate });
    this.#emit();
    return staged.receipt;
  }

  cancelPreview(): boolean {
    if (!this.#preview) return false;
    this.#preview = null;
    this.#emit();
    return true;
  }

  commitPreview(committedAt = new Date().toISOString(), sessionEdit?: CharacterAuthoringSessionEdit): CharacterAuthoringReceipt | null {
    const preview = this.#preview;
    if (!preview) return null;
    this.#preview = null;
    if (preview.base !== this.#document) {
      const stale = receipt({
        command: preview.command,
        status: "stale",
        beforeRevision: this.#document.revision,
        afterRevision: this.#document.revision,
        reason: "미리보기 중 원본 문서가 변경됐어요.",
      });
      this.#emit();
      return stale;
    }
    const result = this.dispatch({ ...preview.command, committedAt }, sessionEdit);
    if (result.status !== "applied") this.#emit();
    return result;
  }

  #restoreHistoricalSnapshot(snapshot: CharacterDocumentV3): void {
    const validated = validateCharacterDocumentV3({
      ...snapshot,
      revision: this.#document.revision + 1,
      createdAt: this.#document.createdAt,
      updatedAt: new Date().toISOString(),
    });
    this.#document = reuseCharacterRenderInputs(snapshot, validated, []);
  }

  undo(): boolean {
    if (this.#preview) this.cancelPreview();
    const entry = this.#undo.pop();
    if (!entry) return false;
    this.#redo.push(entry);
    entry.sessionEdit?.undo();
    if (entry.after !== entry.before) this.#restoreHistoricalSnapshot(entry.before);
    this.#emit();
    return true;
  }

  redo(): boolean {
    if (this.#preview) this.cancelPreview();
    const entry = this.#redo.pop();
    if (!entry) return false;
    this.#undo.push(entry);
    entry.sessionEdit?.apply();
    if (entry.after !== entry.before) this.#restoreHistoricalSnapshot(entry.after);
    this.#emit();
    return true;
  }

  beginJob(jobId: string, startedAt = Date.now()): CharacterAuthoringJobToken {
    if (!COMMAND_ID.test(jobId)) throw new TypeError("jobId 형식이 올바르지 않아요.");
    return Object.freeze({
      jobId,
      documentId: this.#document.documentId,
      baseRevision: this.#document.revision,
      startedAt,
    });
  }

  commitJob(
    token: CharacterAuthoringJobToken,
    input: Omit<CharacterAuthoringCommand, "expectedDocumentId" | "expectedRevision" | "source">,
  ): CharacterAuthoringReceipt {
    return this.dispatch({
      ...input,
      source: "worker",
      expectedDocumentId: token.documentId,
      expectedRevision: token.baseRevision,
    });
  }
}
