import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioBg3dEditorSource } from "./read-studio-bg3d-editor-source";

const source = readStudioBg3dEditorSource();
const admissionSource = readFileSync(
  new URL("./studio-bg3d-model-runtime-admission.ts", import.meta.url),
  "utf8",
);
// 2026-08-21 intentional change: handleUploadModelFiles and handleDeleteModelFromLibrary moved
// out of StudioBackground3D.tsx into studio-bg3d-editor-model-import-actions.ts (editor split).
// Their markers resolve in that module now; the module tail replaces the old end marker.
const modelImportActionsSource = readFileSync(
  new URL("./studio-bg3d-editor-model-import-actions.ts", import.meta.url),
  "utf8",
);
const importBindingsSource = readFileSync(new URL("./studio-bg3d-import-source-binding.ts", import.meta.url), "utf8");
const sessionModelSource = readFileSync(new URL("./studio-bg3d-session-model-storage.ts", import.meta.url), "utf8");
const fallbackSource = readFileSync(new URL("./studio-bg3d-session-model-fallback.ts", import.meta.url), "utf8");
const stageImportSource = readFileSync(new URL("./studio-bg3d-stage-import.ts", import.meta.url), "utf8");
const generatedPartsSource = readFileSync(
  new URL("./studio-bg3d-generated-parts-command.ts", import.meta.url), "utf8",
);
const MODEL_IMPORT_ACTIONS_TAIL =
  "return { handleDeleteModelFromLibrary, handleUploadModelFiles, importModelFiles };";

function sourceBetweenIn(haystack: string, startNeedle: string, endNeedle: string): string {
  const start = haystack.indexOf(startNeedle);
  const end = haystack.indexOf(endNeedle, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return haystack.slice(start, end);
}

function sourceBetween(startNeedle: string, endNeedle: string): string {
  return sourceBetweenIn(source, startNeedle, endNeedle);
}

function expectInOrder(haystack: string, needles: readonly string[]): void {
  let cursor = -1;
  for (const needle of needles) {
    const index = haystack.indexOf(needle, cursor + 1);
    expect(index, `Expected ${JSON.stringify(needle)} after ${cursor}`).toBeGreaterThan(cursor);
    cursor = index;
  }
}

describe("Studio BG3D model placement and persistent deletion integration", () => {
  it("admits additive UI mutations before advancing the authoritative live scene", () => {
    const additive = sourceBetween(
      "const canAdmitSceneNodes = (",
      "const applyMultiSelectDelta = (",
    );
    expect(additive).toContain("live.primitives.length + live.customModels.length > nodeLimit - additionalNodeCount");
    expect(additive).toContain("if (!canAdmitSceneNodes(1)) return");
    expect(additive).toContain("const addGeneratedParts = createStudioBg3dGeneratedPartsCommand({");
    expect(additive).toContain("canAdmitSceneNodes, replace: replaceCanonicalDocumentState, select: setSelectedIds");
    expect(generatedPartsSource).toContain("parts.length === 0");
    expect(generatedPartsSource).toContain("canAdmitSceneNodes(parts.length)");
    expectInOrder(additive, [
      "if (!canAdmitSceneNodes(primitivePairs.length + modelPairs.length)) return",
      "replaceCanonicalDocumentState({",
      "primitives: nextPrimitives",
      "customModels: nextCustomModels",
    ]);
  });

  it("threads revocable leases through decode, cache ownership, and destructive persistence", () => {
    const admission = sourceBetweenIn(
      admissionSource,
      "export async function admitAndCacheStudioBg3dModel(",
      "export function disposeStudioBg3dModelCache(",
    );
    const add = sourceBetween(
      "async function ensureModelRootCached(",
      "function publishPlacementSession(",
    );
    const remove = sourceBetweenIn(
      modelImportActionsSource,
      "async function handleDeleteModelFromLibrary(",
      MODEL_IMPORT_ACTIONS_TAIL,
    );

    expectInOrder(admission, [
      "const task = studioBg3dGlobalAssetLoadGate.run(",
      "async (lease)",
      "lease.throwIfRevoked()",
      "const combinedSignal = combineStudioBg3dAbortSignals(",
      "signal: combinedSignal.signal",
      "if (!lease.isCurrent() || !args.isActive() || !isPolicyCurrent())",
      "loaded.dispose()",
      "args.cache.set(cacheKey, entry)",
      "combinedSignal.dispose()",
    ]);
    expect(add).toContain(
      "isActive: () => isModalAssetSessionCurrent(session) && isOperationCurrent() && isMaterialBackendCurrent?.() !== false",
    );
    expectInOrder(remove, [
      "async (lease) =>",
      "lease.throwIfRevoked()",
      "deleteStoredBg3dModel(storageModelId, { signal: lease.signal })",
      "commitSceneEntityRemoval(plan, { resetHistory: true })",
      "authoritativePersistence: true",
    ]);
  });

  it("runs cheap live-scene admission on every cache hit while caching profile-and-budget attestation", () => {
    const cachedBranch = sourceBetweenIn(
      admissionSource,
      "const cached = args.cache.get(cacheKey);",
      "const pending = args.pending.get(cacheKey);",
    );
    expectInOrder(cachedBranch, [
      "if (cached.runtimeVariant !== runtimeVariant)",
      "assertStudioBg3dModelPlacementAdmission({",
      "if (!cached.admissionPolicyKeys?.has(policyKey))",
      "admitStudioModelSource(args.record, {",
      "if (!args.isActive() || !isPolicyCurrent()) throw new StudioBg3dStaleModalOperationError()",
      "cached.admissionPolicyKeys ??= new Set<string>()",
      "cached.admissionPolicyKeys.add(policyKey)",
      "cached.admittedProfiles.add(policy.profile)",
    ]);
    expect(cachedBranch.match(/assertStudioBg3dModelPlacementAdmission/gu)).toHaveLength(1);
    expectInOrder(sessionModelSource, [
      "export async function admitStudioModelSource(",
      "if (!temporary.has(record)) return admitStoredBg3dModelForRenderingV12(record.id, options)",
      "return library.revalidateStoredBg3dModelForRendering(record, options)",
    ]);
  });

  it("calculates a queued add from the authoritative live ref rather than render closures", () => {
    const ensure = sourceBetween(
      "async function ensureModelRootCached(",
      "async function addCustomModelToScene(",
    );
    expectInOrder(ensure, [
      "await resolveStudioBg3dLibrarySource(",
      "const modelId = record.id",
      "const live = physicsRuntimeSourceRef.current",
      "calculateStudioBg3dPlacedModelBytes(",
      "live.customModels",
      "document: live.document",
    ]);
    expect(ensure).not.toContain("calculateStudioBg3dPlacedModelBytes(\n      customModels");
  });

  it("re-admits distinct attachments and bytes before single, template, and bulk authority advances", () => {
    const ensure = sourceBetween(
      "async function ensureModelRootCached(",
      "function publishPlacementSession(",
    );
    const commit = sourceBetween(
      "commitInstance(asset, transform) {",
      "async function addCustomModelToScene(",
    );
    const upload = sourceBetweenIn(
      modelImportActionsSource,
      "async function importModelFiles(",
      "async function handleDeleteModelFromLibrary(",
    );
    const template = sourceBetween(
      "async function applyUserTemplate(",
      "function reportLtUserPresetMutationFailure(",
    );
    expectInOrder(ensure, [
      "const live = physicsRuntimeSourceRef.current",
      "assertStudioBg3dModelAttachmentAdmission({",
      "await admitAndCacheModel({",
      "if (!bindModelAttachment({",
    ]);
    expectInOrder(commit, [
      "assertStudioBg3dModelAttachmentAdmission({",
      "maximumCumulativeBytes: runtime.document.budgets.complexity.maxModelBytes",
      "commitImmediateHistoryTransition(",
      "replaceCanonicalDocumentState(",
    ]);
    expectInOrder(template, [
      "const bindings = mergeStudioBg3dTemplateAttachmentMaps({",
      "currentAttachments: attachmentByStorageModelIdRef.current",
      "templateAttachments: prepared.nextAttachmentByStorageId",
      "insertedModels: prepared.customModels",
      "assertStudioBg3dModelAttachmentAdmission({",
    ]);
    const templateCommit = template.lastIndexOf("assertStudioBg3dModelAttachmentAdmission({");
    expect(templateCommit).toBeGreaterThan(-1);
    expectInOrder(template.slice(templateCommit), [
      "models: current.customModels",
      "attachments: bindings.attachments",
      "candidateAttachments: bindings.candidates",
      "maximumCumulativeBytes: current.document.budgets.complexity.maxModelBytes",
      "attachmentByStorageModelIdRef.current.clear()",
      "replaceCanonicalDocumentState(",
    ]);
    expectInOrder(importBindingsSource, [
      "export async function planStudioBg3dImportBindings(",
      "const nextAttachmentByStorageId = new Map",
      "const nextStorageIdByAttachment = new Map",
      "findBoundStorageId(nextAttachmentByStorageId, incoming)",
      "attachmentMatchesRecord(existing, incoming)",
      "if (!bindModelAttachment({",
      "attachmentByStorageModelId: nextAttachmentByStorageId",
      "storageModelIdByAttachmentId: nextStorageIdByAttachment",
    ]);
    for (const path of [upload, fallbackSource]) {
      expectInOrder(path, [
        "assertStudioBg3dModelAttachmentAdmission({",
        "await planStudioBg3dImportBindings({",
        "await admitAndCacheModel({",
        "stagedPlacements.push(",
        "assertStudioBg3dModelAttachmentAdmission({",
        "models: current.customModels",
        "candidateAttachments",
        "maximumCumulativeBytes: current.document.budgets.complexity.maxModelBytes",
        "const recast = planStageRecast(ctx,",
        "const grip = planImportedStageGrip(ctx,",
        "commitWithStageModelBindings(ctx, nextAttachmentByStorageId, nextStorageIdByAttachment,",
        "commitStudioBg3dModelImport(ctx, current, placements,",
      ]);
    }
    expectInOrder(stageImportSource, [
      "export function commitWithStageModelBindings(",
      "attachmentByStorageModelIdRef.current.clear()",
      "storageModelIdByAttachmentIdRef.current.clear()",
      "apply(attachments, storageIds);",
      "commit();",
      "apply(previous, previousIds);",
      "export function commitStudioBg3dModelImport(",
      "const selected = grip?.[0] ?? placements[placements.length - 1]",
      "const customModels = grip",
      "[...current.customModels.map(item => item.id === selected.id ? selected : item), grip[1]]",
      "[...current.customModels, ...placements]",
      "ctx.commitImmediateHistoryTransition(",
      "ctx.replaceCanonicalDocumentState({",
      "beforeReplacement && beforeReplacement.primitives.length !== current.primitives.length",
      "primitives: current.primitives",
      "customModels,",
      "view || light || beforeReplacement ? { document }",
    ]);
  });

  it("preflights detachment before IndexedDB delete and advances one snapshot before React state", () => {
    const handler = sourceBetweenIn(
      modelImportActionsSource,
      "async function handleDeleteModelFromLibrary(",
      MODEL_IMPORT_ACTIONS_TAIL,
    );
    const commit = sourceBetween(
      "const commitSceneEntityRemoval = (",
      "const removeSceneEntities = (",
    );
    expectInOrder(handler, [
      "sessionUsesStudioModelStorage(",
      "physicsRuntimeSourceRef.current.customModels, ctx.historyRef?.current",
      "preflightAndDeleteStudioBg3dPersistedModel({",
      "snapshot: physicsRuntimeSourceRef.current",
      "deletePersistedModel: (storageModelId) =>",
      "deleteStoredBg3dModel(storageModelId, { signal: lease.signal })",
      "commitSceneEntityRemoval(plan, { resetHistory: true })",
      "attachmentByStorageModelIdRef.current.delete(id)",
      "deleteStudioBg3dModelCacheVariants(modelRootCacheRef.current, id)",
      "authoritativePersistence: true",
    ]);
    expect(handler).not.toContain("removeSceneEntities(removedInstanceIds)");
    expectInOrder(commit, [
      "replaceCanonicalDocumentState({",
      "primitives: next.primitives",
      "customModels: next.customModels",
      "document: next.document",
    ]);
    expect(commit).toContain("resetStudioBg3dCommandHistory(");
    expect(commit).toContain("createStudioBg3dHistorySnapshot(next)");
  });

  it("waits for a prior destructive lane and replays its durable journal before hydration", () => {
    const restoration = sourceBetween(
      "await studioBg3dModalOperationCoordinator.waitForSceneMutationLane()",
      "}, [open, initialDataUrl, initialScene, modelRenderer]);",
    );
    expectInOrder(restoration, [
      "await studioBg3dModalOperationCoordinator.waitForSceneMutationLane()",
      "resolveBg3dModelHash(attachment.hash",
      "const record = resolution.record",
      "if (resolution.deletionReceipt)",
      "planStudioBg3dDeletedAttachmentReconciliation({",
      "hydrateStudioBg3dDocumentToRuntime({",
      "document: restoredDocument",
    ]);
  });

  it("hands typed command undo and redo through one replacement projection path", () => {
    const undoRedo = sourceBetween(
      'const applyCommandHistoryStep = (direction: "undo" | "redo"): void => {',
      "const canAdmitSceneNodes = (",
    );
    expect(undoRedo).toContain("stepUnifiedStudio3dHistory(commandHistoryRefs, grade, direction)");
    expect(undoRedo).toContain('const doUndo = () => applyCommandHistoryStep("undo")');
    expect(undoRedo).toContain('const doRedo = () => applyCommandHistoryStep("redo")');
    expect(undoRedo.match(/applyOrDeferStudioBg3dHistoryCamera\(/gu)).toHaveLength(1);
    expect(undoRedo.match(/pendingInitialCameraRef/gu)).toHaveLength(1);
    expect(undoRedo.match(/snap\.document\.camera/gu)).toHaveLength(1);
    // 배역 위치만 바뀌면 모델만 갱신하고 먼저 종료한다. 각 경로는 원본을 한 번만 교체한다.
    const boundary = undoRedo.indexOf("const grade = ensureStudio3dGradeHistory(");
    expect(boundary).toBeGreaterThan(0);
    const placement = undoRedo.slice(0, boundary);
    const scene = undoRedo.slice(boundary);
    expect(placement.match(/replaceCanonicalDocumentState\(/gu)).toHaveLength(1);
    expectInOrder(placement, [
      "h.restoreSharedCharacterPlacement(placement, direction)", "if (reason)",
      "replaceCanonicalDocumentState({ customModels: next })", "stepStudioBg3dCommandHistory(", "return;",
    ]);
    expect(placement).not.toContain("applyOrDeferStudioBg3dHistoryCamera(");
    expect(scene.match(/replaceCanonicalDocumentState\(/gu)).toHaveLength(1);
    expectInOrder(scene, ["stepUnifiedStudio3dHistory(", "replaceCanonicalDocumentState(", "applyOrDeferStudioBg3dHistoryCamera("]);
  });
  it("publishes the complete canonical revision before any React setter", () => {
    const canonical = readFileSync(new URL("./useStudioBg3dCanonicalDocumentState.ts", import.meta.url), "utf8");
    expectInOrder(canonical, [
      "revision: current.revision + 1", "liveSceneRef.current = next",
      "setPrimitivesState(nextPrimitives)", "setCustomModelsState(nextModels)",
      "setSceneBaseDocumentState(nextDocument)", "setCanonicalRevision(next.revision)",
    ]);
    expect(canonical.match(/liveSceneRef\.current = next/gu)).toHaveLength(1);
  });

});
