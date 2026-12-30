/**
 * Pure boundary between StudioBackground3D's legacy runtime arrays and the engine-neutral scene
 * document. IndexedDB model ids are accepted only as ephemeral lookup keys and are never copied
 * into a persisted document.
 */

import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
  StudioBg3dSceneDocumentBudgetError,
  normalizeStudioBg3dGlbAttachment,
  normalizeStudioBg3dSceneDocument,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  type StudioBg3dModelAttachment,
  type StudioBg3dSceneDocument,
  type StudioBg3dSceneNode,
} from "./studio-bg3d-scene-document";

import {
  STUDIO_BG3D_RUNTIME_ADAPTER_MAX_SCAN_ITEMS,
  StudioBg3dRuntimeAdapterError,
  failAdapter,
  type StudioBg3dDocumentToRuntimeInput,
  type StudioBg3dDocumentToRuntimeResult,
  type StudioBg3dRuntimeToDocumentAttempt,
  type StudioBg3dRuntimeToDocumentInput,
  type StudioBg3dRuntimeToDocumentResult,
} from "./studio-bg3d-scene-runtime-contract";
import {
  StudioBg3dRuntimeDiagnosticCollector as DiagnosticCollector,
  bg3dJsonStructuresEqual as jsonStructuresEqual,
  isFiniteBg3dVec3 as isFiniteVec3,
  isSafeBg3dNodeId as isSafeNodeId,
  isSafeBg3dStorageModelId as isSafeStorageModelId,
  modelNodeFromBg3dRuntime as modelNodeFromRuntime,
  primitiveNodeFromBg3dRuntime as primitiveNodeFromRuntime,
} from "./studio-bg3d-scene-runtime-nodes";

import { studioBg3dNodeRuntimeExtras } from "./studio-bg3d-runtime-organization";
import { studioBg3dMaterialDocumentForNodes } from "../contracts/studio-bg3d-material-dependencies";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";

export {
  STUDIO_BG3D_RUNTIME_ADAPTER_MAX_DIAGNOSTICS,
  STUDIO_BG3D_RUNTIME_ADAPTER_MAX_SCAN_ITEMS,
  StudioBg3dRuntimeAdapterError,
  type StudioBg3dDocumentToRuntimeInput,
  type StudioBg3dDocumentToRuntimeResult,
  type StudioBg3dRuntimeAdapterCounts,
  type StudioBg3dRuntimeAdapterDiagnostic,
  type StudioBg3dRuntimeAdapterDiagnosticCode,
  type StudioBg3dRuntimeAdapterDirection,
  type StudioBg3dRuntimeToDocumentAttempt,
  type StudioBg3dRuntimeToDocumentInput,
  type StudioBg3dRuntimeToDocumentResult,
} from "./studio-bg3d-scene-runtime-contract";

interface PendingNode {
  readonly node: StudioBg3dSceneNode;
  readonly source: "primitive" | "custom-model";
  readonly sourceIndex: number;
}

interface StrictRoundTrip {
  readonly document: StudioBg3dSceneDocument;
  readonly serialized: string;
}

function strictRoundTrip(raw: unknown): StrictRoundTrip | null {
  const serialized = serializeStudioBg3dSceneDocument(raw);
  if (!serialized) return null;
  const document = parseStudioBg3dSceneDocument(serialized);
  if (!document || serializeStudioBg3dSceneDocument(document) !== serialized) return null;
  return { document, serialized };
}

/** Internal runtime arrays are editor state, so sanitize them explicitly before persistence. */
function normalizedRuntimeRoundTrip(raw: unknown): StrictRoundTrip | null {
  return strictRoundTrip(normalizeStudioBg3dSceneDocument(raw));
}

function settingsOnlyDocument(
  base: StudioBg3dSceneDocument,
  attachments: readonly StudioBg3dModelAttachment[],
  nodes: readonly StudioBg3dSceneNode[]
): StudioBg3dSceneDocument {
  return studioBg3dMaterialDocumentForNodes(base, attachments, nodes);
}

function canonicalBaseDocument(
  raw: StudioBg3dSceneDocument | undefined,
  diagnostics: DiagnosticCollector
): StudioBg3dSceneDocument {
  if (!raw) return DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  const roundTrip = strictRoundTrip(raw);
  if (roundTrip) return roundTrip.document;
  diagnostics.add("invalid-base-document", "base");
  return DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
}

function readMapValue<Key, Value>(map: ReadonlyMap<Key, Value>, key: Key): Value | undefined {
  try {
    return map.get(key);
  } catch {
    return undefined;
  }
}

function nodesMatchPrefix(
  pending: readonly PendingNode[],
  count: number,
  document: StudioBg3dSceneDocument
): boolean {
  if (document.nodes.length !== count) return false;
  for (let index = 0; index < count; index += 1) {
    const expected = pending[index]?.node;
    const actual = document.nodes[index];
    if (
      !expected ||
      !actual ||
      expected.id !== actual.id ||
      expected.kind !== actual.kind ||
      (expected.kind === "model" &&
        (actual.kind !== "model" || expected.attachmentId !== actual.attachmentId))
    ) {
      return false;
    }
  }
  return true;
}

function shotStateMatches(
  base: StudioBg3dSceneDocument,
  document: StudioBg3dSceneDocument,
): boolean {
  return jsonStructuresEqual(base.shots, document.shots) &&
    base.activeShotId === document.activeShotId &&
    jsonStructuresEqual(base.pinnedVersionedCut, document.pinnedVersionedCut);
}

/** Converts legacy runtime arrays to a strict, persistence-safe canonical scene document. */
export function adaptStudioBg3dRuntimeToDocument(
  input: StudioBg3dRuntimeToDocumentInput
): StudioBg3dRuntimeToDocumentResult {
  const diagnostics = new DiagnosticCollector("runtime-to-document");
  const base = canonicalBaseDocument(input.baseDocument, diagnostics);
  const primitives = Array.isArray(input.primitives) ? input.primitives : [];
  const customModels = Array.isArray(input.customModels) ? input.customModels : [];
  if (!Array.isArray(input.primitives)) diagnostics.add("invalid-runtime-collection", "primitive");
  if (!Array.isArray(input.customModels)) {
    diagnostics.add("invalid-runtime-collection", "custom-model");
  }
  if (primitives.length > STUDIO_BG3D_RUNTIME_ADAPTER_MAX_SCAN_ITEMS) {
    failAdapter("input-scan-limit-exceeded", "primitive");
  }
  if (customModels.length > STUDIO_BG3D_RUNTIME_ADAPTER_MAX_SCAN_ITEMS) {
    failAdapter("input-scan-limit-exceeded", "custom-model");
  }

  const pending: PendingNode[] = [];
  const nodeIds = new Set<string>();
  const attachments: StudioBg3dModelAttachment[] = [];
  const attachmentById = new Map<string, { attachment: StudioBg3dModelAttachment; json: string }>();
  const attachmentIdByHash = new Map<string, string>();
  let cumulativeModelBytes = 0;
  const nodeLimit = Math.min(
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
    base.budgets.complexity.maxNodes
  );

  const primitiveScanCount = primitives.length;
  for (let index = 0; index < primitiveScanCount; index += 1) {
    const node = primitiveNodeFromRuntime(primitives[index] as BgPrimitive);
    if (!node) {
      diagnostics.add("invalid-primitive", "primitive", { sourceIndex: index });
      continue;
    }
    if (nodeIds.has(node.id)) {
      diagnostics.add("duplicate-node-id", "primitive", {
        sourceIndex: index,
        nodeId: node.id,
      });
      continue;
    }
    if (pending.length >= nodeLimit) {
      failAdapter("node-budget-exceeded", "primitive", {
        sourceIndex: index,
        nodeId: node.id,
      });
    }
    pending.push({ node, source: "primitive", sourceIndex: index });
    nodeIds.add(node.id);
  }
  const customModelScanCount = customModels.length;
  for (let index = 0; index < customModelScanCount; index += 1) {
    const instance = customModels[index] as BgCustomModelInstance;
    if (
      !instance ||
      !isSafeNodeId(instance.id) ||
      !isSafeStorageModelId(instance.modelId) ||
      !isFiniteVec3(instance.position) ||
      !isFiniteVec3(instance.rotation) ||
      !isFiniteVec3(instance.scale)
    ) {
      diagnostics.add("invalid-custom-model", "custom-model", { sourceIndex: index });
      continue;
    }
    if (nodeIds.has(instance.id)) {
      diagnostics.add("duplicate-node-id", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }
    if (pending.length >= nodeLimit) {
      failAdapter("node-budget-exceeded", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
    }

    const rawAttachment = readMapValue(input.attachmentByStorageModelId, instance.modelId);
    if (rawAttachment === undefined) {
      diagnostics.add("unresolved-storage-model", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }
    const attachment = normalizeStudioBg3dGlbAttachment(rawAttachment);
    if (!attachment) {
      diagnostics.add("invalid-attachment-binding", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }
    if (attachment.id === instance.modelId) {
      diagnostics.add("unsafe-identity-binding", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }

    const json = JSON.stringify(attachment);
    const existingById = attachmentById.get(attachment.id);
    if (existingById && existingById.json !== json) {
      diagnostics.add("conflicting-attachment-id", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }
    const existingIdForHash = attachmentIdByHash.get(attachment.hash);
    if (existingIdForHash && existingIdForHash !== attachment.id) {
      diagnostics.add("conflicting-attachment-hash", "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }
    if (!existingById) {
      if (attachments.length >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS) {
        failAdapter("attachment-budget-exceeded", "custom-model", {
          sourceIndex: index,
          nodeId: instance.id,
        });
      }
      if (
        cumulativeModelBytes + attachment.byteSize >
        base.budgets.complexity.maxModelBytes
      ) {
        failAdapter("model-byte-budget-exceeded", "custom-model", {
          sourceIndex: index,
          nodeId: instance.id,
        });
      }
      attachments.push(attachment);
      attachmentById.set(attachment.id, { attachment, json });
      attachmentIdByHash.set(attachment.hash, attachment.id);
      cumulativeModelBytes += attachment.byteSize;
    }

    const modelNode = modelNodeFromRuntime(instance, attachment.id);
    if (!modelNode.node) {
      diagnostics.add(modelNode.diagnosticCode, "custom-model", {
        sourceIndex: index,
        nodeId: instance.id,
      });
      continue;
    }
    pending.push({ node: modelNode.node, source: "custom-model", sourceIndex: index });
    nodeIds.add(modelNode.node.id);
  }
  let roundTrip: StrictRoundTrip | null;
  const emittedNodes = pending.map((entry) => entry.node);
  const referencedAttachmentIds = new Set(emittedNodes.flatMap((node) =>
    node.kind === "model" ? [node.attachmentId] : []));
  const emittedAttachments = attachments.filter((attachment) =>
    referencedAttachmentIds.has(attachment.id));
  try {
    roundTrip = normalizedRuntimeRoundTrip(
      settingsOnlyDocument(base, emittedAttachments, emittedNodes),
    );
  } catch (cause) {
    if (cause instanceof StudioBg3dSceneDocumentBudgetError) {
      failAdapter("persistence-byte-budget-exceeded", "document", {}, cause);
    }
    throw cause;
  }
  if (!roundTrip) failAdapter("persistence-byte-budget-exceeded", "document");
  if (!nodesMatchPrefix(pending, pending.length, roundTrip.document)) {
    failAdapter("persistence-byte-budget-exceeded", "document");
  }
  if (!shotStateMatches(base, roundTrip.document)) {
    failAdapter("lossy-shot-repair", "base");
  }

  const emittedPrimitives = roundTrip.document.nodes.filter(
    (node) => node.kind === "primitive"
  ).length;
  const emittedCustomModels = roundTrip.document.nodes.length - emittedPrimitives;
  const finished = diagnostics.finish();
  return {
    document: roundTrip.document,
    serialized: roundTrip.serialized,
    ...finished,
    counts: Object.freeze({
      inputPrimitives: primitives.length,
      inputCustomModels: customModels.length,
      emittedPrimitives,
      emittedCustomModels,
      droppedPrimitives: primitives.length - emittedPrimitives,
      droppedCustomModels: customModels.length - emittedCustomModels,
    }),
  };
}

/**
 * Product/UI boundary for the throwing adapter. Budget failures are expected admission outcomes,
 * not render/event-loop exceptions; unexpected programmer errors continue to propagate.
 */
export function tryAdaptStudioBg3dRuntimeToDocument(
  input: StudioBg3dRuntimeToDocumentInput,
): StudioBg3dRuntimeToDocumentAttempt {
  try {
    return { ok: true, value: adaptStudioBg3dRuntimeToDocument(input) };
  } catch (error) {
    if (error instanceof StudioBg3dRuntimeAdapterError) {
      return { ok: false, error };
    }
    throw error;
  }
}

/** Hydrates a strict canonical document into fresh legacy runtime arrays using explicit bindings. */
export function hydrateStudioBg3dDocumentToRuntime(
  input: StudioBg3dDocumentToRuntimeInput
): StudioBg3dDocumentToRuntimeResult {
  const diagnostics = new DiagnosticCollector("document-to-runtime");
  const canonical = strictRoundTrip(input.document);
  if (!canonical) {
    diagnostics.add("invalid-scene-document", "document");
    const finished = diagnostics.finish();
    return {
      ok: false,
      primitives: [],
      customModels: [],
      ...finished,
      counts: Object.freeze({
        inputPrimitives: 0,
        inputCustomModels: 0,
        emittedPrimitives: 0,
        emittedCustomModels: 0,
        droppedPrimitives: 0,
        droppedCustomModels: 0,
      }),
    };
  }

  const primitives: BgPrimitive[] = [];
  const customModels: BgCustomModelInstance[] = [];
  const attachmentIdByStorageModelId = new Map<string, string>();
  let inputPrimitives = 0;
  let inputCustomModels = 0;
  for (let index = 0; index < canonical.document.nodes.length; index += 1) {
    const node = canonical.document.nodes[index];
    if (node.kind === "primitive") {
      inputPrimitives += 1;
      primitives.push({
        id: node.id,
        kind: node.primitiveKind,
        color: node.color,
        materialOverride: node.materialOverride ? { ...node.materialOverride } : undefined,
        name: node.name !== node.primitiveKind ? node.name : undefined,
        position: [...node.transform.position],
        rotation: [...node.transform.rotation],
        scale: [...node.transform.scale],
        visible: node.visible !== false,
        locked: node.locked === true,
        parentId: node.parentId ?? null,
        ...studioBg3dNodeRuntimeExtras(node),
      });
      continue;
    }

    inputCustomModels += 1;
    const storageModelId = readMapValue(
      input.storageModelIdByAttachmentId,
      node.attachmentId
    );
    if (storageModelId === undefined) {
      diagnostics.add("unresolved-attachment", "custom-model", {
        sourceIndex: index,
        nodeId: node.id,
      });
      continue;
    }
    if (!isSafeStorageModelId(storageModelId)) {
      diagnostics.add("invalid-storage-binding", "custom-model", {
        sourceIndex: index,
        nodeId: node.id,
      });
      continue;
    }
    if (storageModelId === node.attachmentId) {
      diagnostics.add("unsafe-identity-binding", "custom-model", {
        sourceIndex: index,
        nodeId: node.id,
      });
      continue;
    }
    const existingAttachmentId = attachmentIdByStorageModelId.get(storageModelId);
    if (existingAttachmentId && existingAttachmentId !== node.attachmentId) {
      diagnostics.add("conflicting-storage-binding", "custom-model", {
        sourceIndex: index,
        nodeId: node.id,
      });
      continue;
    }
    attachmentIdByStorageModelId.set(storageModelId, node.attachmentId);
    customModels.push({
      id: node.id,
      modelId: storageModelId,
      name: node.name !== "GLB 모델" ? node.name : undefined,
      position: [...node.transform.position],
      rotation: [...node.transform.rotation],
      scale: [...node.transform.scale],
      visible: node.visible !== false,
      locked: node.locked === true,
      parentId: node.parentId ?? null,
      ...studioBg3dNodeRuntimeExtras(node),
      ...(node.bodyProportions ? { bodyProportions: { ...node.bodyProportions } } : {}),
      materialOverride: node.materialOverride ? { ...node.materialOverride } : undefined,
      modelTexturePaint: node.modelTexturePaint ? {
        ...node.modelTexturePaint,
        targets: node.modelTexturePaint.targets.map((target) => ({
          targetKey: target.targetKey,
          paint: {
            ...target.paint,
            strokes: target.paint.strokes.map((stroke) => ({
              ...stroke,
              points: stroke.points.map((point) => [...point] as [number, number]),
            })),
          },
        })),
      } : undefined,
      animation: node.animation ? { ...node.animation } : undefined,
      pose: node.pose ? {
        ...node.pose,
        joints: node.pose.joints.map((joint) => ({
          jointKey: joint.jointKey,
          rotationOffset: [...joint.rotationOffset],
        })),
      } : undefined,
      morph: node.morph ? {
        ...node.morph,
        targets: node.morph.targets.map((target) => ({ ...target })),
      } : undefined,
      constraints: node.constraints ? {
        ...node.constraints,
        aims: node.constraints.aims.map((aim) => ({ ...aim, target: [...aim.target] })),
        ...(node.constraints.twoBoneIks ? {
          twoBoneIks: node.constraints.twoBoneIks.map((ik) => ({
            ...ik,
            target: [...ik.target],
            poleTarget: [...ik.poleTarget],
          })),
        } : {}),
      } : undefined,
    });
  }

  const finished = diagnostics.finish();
  return {
    ok: true,
    primitives,
    customModels,
    ...finished,
    counts: Object.freeze({
      inputPrimitives,
      inputCustomModels,
      emittedPrimitives: primitives.length,
      emittedCustomModels: customModels.length,
      droppedPrimitives: inputPrimitives - primitives.length,
      droppedCustomModels: inputCustomModels - customModels.length,
    }),
  };
}
