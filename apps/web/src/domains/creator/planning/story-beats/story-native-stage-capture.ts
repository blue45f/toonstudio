import "./story-native-stage-i18n";
import { translateNow as t } from "@/shared/lib/i18n";
import { z } from "zod";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "../../contracts/studio-bg3d-scene-document";
import { parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { createStudioShared3dSceneSession, parseStudioShared3dCharacterStageTransform } from "../../workspace/shared-3d-scene-bridge";
import { sha256HexPortable } from "../../studio-sha256";
import { storyNativeStageReferenceSchema } from "./story-native-stage-reference";
import type { StudioBackground3DInsertResult, StudioVrmPoserInsertResult } from "../../scene-3d/studio-3d-insert-contract";
import type { StoryNativeStageReference, StoryNativeStageScope } from "./story-native-stage-reference";

export const STORY_NATIVE_STAGE_MAX_RECORD_CHARS = 58 * 1024 * 1024;
const MAX_PNG_CHARS = 18 * 1024 * 1024;
const MAX_PIXELS = 16_777_216;
const id = z.string().min(1).max(256);
const dimension = z.number().int().positive().max(8192);
export const storyNativeStageScopeSchema = z.object({ owner: id, projectId: id, cutId: id }).strict();
const rasterSchema = z.object({
  dataUrl: z.string().max(MAX_PNG_CHARS).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/u),
  width: dimension, height: dimension,
}).strict();
const vrmSceneSchema = z.unknown().transform((value, context) => {
  const serialized = serializeStudioVrmSceneDocument(value);
  const scene = serialized ? parseStudioVrmSceneDocument(serialized) : null;
  if (scene) return scene;
  context.addIssue({ code: "custom", message: t("storyNativeStage.error.readCharacterScene") });
  return z.NEVER;
});
const bgSceneSchema = z.unknown().transform((value, context) => {
  const serialized = serializeStudioBg3dSceneDocument(value);
  const scene = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
  if (scene) return scene;
  context.addIssue({ code: "custom", message: t("storyNativeStage.error.readBackgroundScene") });
  return z.NEVER;
});
const transformSchema = z.unknown().transform((value, context) => {
  const transform = parseStudioShared3dCharacterStageTransform(value);
  if (transform) return transform;
  context.addIssue({ code: "custom", message: t("storyNativeStage.error.readPlacement") });
  return z.NEVER;
});
export const storyNativeStageActorSchema = z.object({
  elementId: id, label: z.string().min(1).max(160), scene: vrmSceneSchema, preview: rasterSchema,
}).strict();
const placementSchema = z.object({ elementId: id, expectedRuntimeKey: z.string().min(1).max(512), transform: transformSchema }).strict();
const recordSchema = z.object({
  kind: z.literal("toonstudio.story-native-stage-capture"), version: z.literal(1),
  captureId: z.string().uuid(), scope: storyNativeStageScopeSchema, createdAtIso: z.string().datetime(),
  actors: z.tuple([storyNativeStageActorSchema, storyNativeStageActorSchema]),
  composite: rasterSchema, background: bgSceneSchema,
  placements: z.tuple([placementSchema, placementSchema]),
}).strict();

export type StoryNativeStageActor = z.infer<typeof storyNativeStageActorSchema>;
export type StoryNativeStageCapture = z.infer<typeof recordSchema>;
export interface StoryNativeStageSnapshot {
  readonly record: StoryNativeStageCapture;
  readonly reference: StoryNativeStageReference;
}

export function storyNativeStageHash(value: string | Uint8Array): `sha256:${string}` {
  return `sha256:${sha256HexPortable(typeof value === "string" ? new TextEncoder().encode(value) : value)}`;
}

/** 이름·표정·포즈만 다른 같은 모델을 서로 다른 VRM으로 세지 않는다. */
export function storyNativeStageModelIdentity(actor: StoryNativeStageActor): string {
  const model = actor.scene.model;
  return model.source === "bundled" ? `bundled:${model.id}` : `attachment:${model.hash}`;
}

export function storyNativeStagePngBytes(raster: StoryNativeStageActor["preview"]): Uint8Array {
  const valid = rasterSchema.parse(raster);
  if (valid.width * valid.height > MAX_PIXELS) throw new RangeError(t("storyNativeStage.error.pixelLimit"));
  const body = valid.dataUrl.slice("data:image/png;base64,".length);
  const decoded = atob(body);
  if (btoa(decoded) !== body) throw new Error(t("storyNativeStage.error.invalidPngBase64"));
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  inspectStudioPngStructure(bytes, valid.width, valid.height);
  return bytes;
}

export function createStoryNativeStageActor(elementId: string, label: string, result: StudioVrmPoserInsertResult): StoryNativeStageActor {
  // 포저는 PNG 뒤에 메타데이터 fragment를 붙인다. PNG 바이트는 바꾸지 않고 정본 장면을 별도 보관한다.
  const actor = storyNativeStageActorSchema.parse({ elementId, label, scene: result.scene,
    preview: { dataUrl: result.pngDataUrl.split("#", 1)[0], width: result.width, height: result.height } });
  storyNativeStagePngBytes(actor.preview);
  return actor;
}

function verifyRecord(record: StoryNativeStageCapture): void {
  const [first, second] = record.actors;
  if (first.elementId === second.elementId || storyNativeStageModelIdentity(first) === storyNativeStageModelIdentity(second)) {
    throw new Error(t("storyNativeStage.error.distinctModels"));
  }
  if (record.background.output.sixPassLt || record.background.pinnedVersionedCut) {
    throw new Error(t("storyNativeStage.error.unsupportedCaptureMode"));
  }
  const session = createStudioShared3dSceneSession(record.actors);
  if (session.characters.length !== 2 || session.omittedCharacterCount !== 0) throw new Error(t("storyNativeStage.error.missingCharacterSources"));
  const captured = new Set<string>();
  for (const placement of record.placements) {
    const source = session.characters.find(({ elementId }) => elementId === placement.elementId);
    if (!source || captured.has(placement.elementId) || source.runtimeKey !== placement.expectedRuntimeKey
      || source.compatibility.previewOmissions.length > 0) throw new Error(t("storyNativeStage.error.staleRuntimeReceipt"));
    captured.add(placement.elementId);
  }
  for (const actor of record.actors) storyNativeStagePngBytes(actor.preview);
  storyNativeStagePngBytes(record.composite);
}

function referenceFor(record: StoryNativeStageCapture): StoryNativeStageReference {
  return { kind: "toonstudio.story-native-stage-reference", version: 1, captureId: record.captureId, cutId: record.scope.cutId,
    recordHash: storyNativeStageHash(JSON.stringify(record)),
    compositeHash: storyNativeStageHash(storyNativeStagePngBytes(record.composite)),
    width: record.composite.width, height: record.composite.height };
}

export function parseStoryNativeStageCapture(value: unknown, scope: StoryNativeStageScope, reference?: StoryNativeStageReference): StoryNativeStageSnapshot {
  const validScope = storyNativeStageScopeSchema.parse(scope);
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  if (!raw || raw.length > STORY_NATIVE_STAGE_MAX_RECORD_CHARS) throw new RangeError(t("storyNativeStage.error.recordSize"));
  const record = recordSchema.parse(JSON.parse(raw));
  if (record.scope.owner !== validScope.owner || record.scope.projectId !== validScope.projectId || record.scope.cutId !== validScope.cutId) {
    throw new Error(t("storyNativeStage.error.wrongScope"));
  }
  verifyRecord(record);
  const computed = referenceFor(record);
  if (reference) {
    const expected = storyNativeStageReferenceSchema.parse(reference);
    if (Object.keys(computed).some((key) => Reflect.get(computed, key) !== Reflect.get(expected, key))) {
      throw new Error(t("storyNativeStage.error.hashMismatch"));
    }
  }
  return { record, reference: computed };
}

export function captureStoryNativeStage(input: {
  readonly scope: StoryNativeStageScope;
  readonly actors: readonly [StoryNativeStageActor, StoryNativeStageActor];
  readonly result: StudioBackground3DInsertResult;
  readonly captureId?: string;
  readonly createdAtIso?: string;
}): StoryNativeStageSnapshot {
  const capture = input.result.linkedCharacterCapture;
  if (input.result.kind !== "separated" || !capture || capture.kind !== "full-fidelity-linked-vrm-capture"
    || capture.elementIds.length !== 2 || new Set(capture.elementIds).size !== 2
    || capture.stagePlacements.length !== 2 || input.actors.some(({ elementId }) => !capture.elementIds.includes(elementId))
    || input.result.magicFilterMask || input.result.frozenVrmSixPassCapture || input.result.cutWorkResources
    || input.result.sharedStageMutation?.kind === "unlink"
    || input.result.sharedStageMutation?.kind === "background-only"
    || input.result.materialization?.kind === "detached-editable-composite") {
    throw new Error(t("storyNativeStage.error.missingFullCapture"));
  }
  return parseStoryNativeStageCapture({
    kind: "toonstudio.story-native-stage-capture", version: 1,
    captureId: input.captureId ?? crypto.randomUUID(), scope: input.scope, createdAtIso: input.createdAtIso ?? new Date().toISOString(),
    actors: input.actors, background: input.result.bg3dScene,
    composite: { dataUrl: input.result.compositePngDataUrl, width: input.result.width, height: input.result.height },
    placements: input.actors.map(({ elementId }) => capture.stagePlacements.find((placement) => placement.elementId === elementId)),
  }, input.scope);
}

function decodeImage(image: HTMLImageElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
    const fail = (cause: unknown) => { if (!settled) { settled = true; cleanup(); reject(cause); } };
    const abort = () => fail(signal.reason ?? new DOMException(t("storyNativeStage.error.decodeCancelled"), "AbortError"));
    const timer = setTimeout(() => fail(new Error(t("storyNativeStage.error.decodeTimeout"))), 20_000);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { abort(); return; }
    void Promise.resolve().then(() => { if (!settled) return image.decode(); }).then(() => {
      if (!settled) { settled = true; cleanup(); resolve(); }
    }, fail);
  });
}

/** 실제 브라우저 디코더를 통과한 원본 치수만 허용하며 재인코딩·축소하지 않는다. */
export async function verifyStoryNativeStageRasters(record: StoryNativeStageCapture, signal: AbortSignal): Promise<void> {
  for (const raster of [record.composite, ...record.actors.map(({ preview }) => preview)]) {
    signal.throwIfAborted();
    storyNativeStagePngBytes(raster);
    const image = new Image();
    try {
      image.src = raster.dataUrl;
      await decodeImage(image, signal);
      signal.throwIfAborted();
      if (image.naturalWidth !== raster.width || image.naturalHeight !== raster.height) throw new Error(t("storyNativeStage.error.decodedSize"));
    } finally { image.src = ""; }
  }
}
