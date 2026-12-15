import "./story-native-stage-i18n";
import { translateNow as t } from "@/shared/lib/i18n";
import { withPlanningDocument } from "../studio-planning-document-store";
import { assertStoryNativeStageAccess, storyNativeStageReferenceSchema } from "./story-native-stage-reference";
import { parseStoryNativeStageCapture, storyNativeStageHash, storyNativeStageScopeSchema, verifyStoryNativeStageRasters } from "./story-native-stage-capture";
import type { StoryNativeStageSnapshot } from "./story-native-stage-capture";
import type { StoryNativeStageAccess, StoryNativeStageReference, StoryNativeStageScope } from "./story-native-stage-reference";

export class StoryNativeStageMissingError extends Error {
  constructor() { super(t("storyNativeStage.error.missingDeviceRecord")); this.name = "StoryNativeStageMissingError"; }
}

function recordKey(scope: StoryNativeStageScope, reference: StoryNativeStageReference): string {
  const valid = storyNativeStageScopeSchema.parse(scope);
  const receipt = storyNativeStageReferenceSchema.parse(reference);
  return `story-native-stage:${storyNativeStageHash(JSON.stringify(valid)).slice(7)}:${receipt.captureId}`;
}

/** 기존 SQLite/OPFS 소유권·직렬화 경계를 재사용하고 완료를 읽기 검증한 뒤에만 반환한다. */
export async function saveStoryNativeStage(snapshot: StoryNativeStageSnapshot, access: StoryNativeStageAccess): Promise<StoryNativeStageSnapshot> {
  assertStoryNativeStageAccess(access);
  const verified = parseStoryNativeStageCapture(snapshot.record, snapshot.record.scope, snapshot.reference);
  await verifyStoryNativeStageRasters(verified.record, access.signal);
  assertStoryNativeStageAccess(access);
  const key = recordKey(verified.record.scope, verified.reference);
  const raw = JSON.stringify(verified.record);
  return withPlanningDocument("studio-plotr-workbenches", key, async (store, previous) => {
    assertStoryNativeStageAccess(access);
    if (previous !== null && previous !== raw) throw new Error(t("storyNativeStage.error.immutableCaptureId"));
    if (previous === null) await store.set(key, raw);
    assertStoryNativeStageAccess(access);
    const stored = await store.get(key);
    if (stored !== raw) throw new Error(t("storyNativeStage.error.storageReadback"));
    assertStoryNativeStageAccess(access);
    return parseStoryNativeStageCapture(stored, verified.record.scope, verified.reference);
  }, { importLegacy: false });
}

export async function readStoryNativeStage(scope: StoryNativeStageScope, reference: StoryNativeStageReference, access: StoryNativeStageAccess): Promise<StoryNativeStageSnapshot> {
  assertStoryNativeStageAccess(access);
  const key = recordKey(scope, reference);
  const snapshot = await withPlanningDocument("studio-plotr-workbenches", key, async (_store, raw) => {
    assertStoryNativeStageAccess(access);
    if (raw === null) throw new StoryNativeStageMissingError();
    return parseStoryNativeStageCapture(raw, scope, reference);
  }, { importLegacy: false });
  await verifyStoryNativeStageRasters(snapshot.record, access.signal);
  assertStoryNativeStageAccess(access);
  return snapshot;
}
