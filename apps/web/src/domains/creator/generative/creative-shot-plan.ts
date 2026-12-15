import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { CreativeImageResult } from "./creative-image-engine";
import type { CreativeImageScope } from "./creative-image-history";
import { CINEMATIC_CAMERA_MOVES, compileMotionDirectorPlan, type CinematicCameraMoveId } from "./motion-director-planner";

const t = (ko: string, en: string) => translateBilingualPair("CreativeShotPlanner", ko, en);
const namespace = "studio-creative-shot-plan";
export const SHOT_LIMIT = 16;
export const SHOT_PLAN_BYTES = 128 * 1024;
const scopeField = z.string().min(1).max(160).refine((value) => value.trim() === value && [...value].every((char) => {
  const code = char.codePointAt(0) ?? 0;
  return code > 31 && code !== 127;
}));
const scopeSchema = z.object({ ownerId: scopeField, projectId: scopeField }).strict();
const camera = z.string().transform((value, context): CinematicCameraMoveId => {
  const entry = CINEMATIC_CAMERA_MOVES.find((item) => item.id === value);
  if (entry) return entry.id;
  context.addIssue({ code: "custom", message: "camera" });
  return z.NEVER;
});
const shotSchema = z.object({
  id: z.string().uuid(), imageId: z.string().uuid(), imageCreatedAt: z.number().int().nonnegative().safe(),
  action: z.string().max(800), camera, intensity: z.number().int().min(10).max(100),
  seconds: z.number().int().min(1).max(15),
}).strict();
const planSchema = z.object({
  schemaVersion: z.literal(1), continuity: z.string().max(320),
  shots: z.array(shotSchema).max(SHOT_LIMIT).refine((shots) => new Set(shots.map((shot) => shot.id)).size === shots.length),
}).strict();
const savedSchema = z.object({ scope: scopeSchema, revision: z.string().uuid(), plan: planSchema }).strict();

export type CreativeShot = z.infer<typeof shotSchema>;
export type CreativeShotPlan = z.infer<typeof planSchema>;
export interface SavedCreativeShotPlan { plan: CreativeShotPlan; revision: string | null }
export const emptyShotPlan = (): CreativeShotPlan => ({ schemaVersion: 1, continuity: "", shots: [] });

export function makeImageShot(image: CreativeImageResult): CreativeShot {
  return {
    id: crypto.randomUUID(), imageId: image.id, imageCreatedAt: image.createdAt,
    action: "", camera: "static-locked", intensity: 45, seconds: 3,
  };
}

export function resolveShotImage(shot: CreativeShot, images: readonly CreativeImageResult[]) {
  return images.find((image) => image.id === shot.imageId && image.createdAt === shot.imageCreatedAt);
}

/** 이미지 보관함에는 원본 지시를 남기고 영상 입력용 사본에서만 장면 지시를 바꾼다. */
export function prepareShotForVideo(plan: CreativeShotPlan, id: string, images: readonly CreativeImageResult[]) {
  const checked = planSchema.parse(plan);
  const shot = checked.shots.find((item) => item.id === id);
  const image = shot && resolveShotImage(shot, images);
  if (!shot || !image) throw new Error(t("장면에 쓸 이미지를 다시 연결해 주세요.", "Reconnect the image for this shot."));
  if (!shot.action.trim()) throw new Error(t("장면에서 일어날 동작을 입력해 주세요.", "Describe what happens in the shot."));
  const motion = compileMotionDirectorPlan({
    operation: "image-to-video", singleCoreActionKo: shot.action, cameraMoveId: shot.camera, motionIntensity: shot.intensity,
    subjectIdentityKo: "", sceneAtmosphereKo: "", activeMotionRegions: [], lockFaceAndCostume: true, lockBackgroundPerspective: true,
  });
  const continuity = checked.continuity.trim();
  const userPrompt = motion.compiledPrompt + (continuity ? "\n[Continuity] " + continuity : "");
  if (userPrompt.length > 2000) throw new Error(t("장면 지시를 더 짧게 적어 주세요.", "Shorten the shot description."));
  return { ...image, userPrompt };
}

function invalidPlan() {
  return new Error(t("샷 구성 파일의 내용과 크기를 확인해 주세요.", "Check the content and size of the shot plan."));
}
function bounded(raw: string, limit = SHOT_PLAN_BYTES) {
  return raw.length <= limit && new TextEncoder().encode(raw).byteLength <= limit;
}

export function exportShotPlan(value: CreativeShotPlan): string {
  const parsed = planSchema.safeParse(value);
  if (!parsed.success) throw invalidPlan();
  const raw = JSON.stringify(parsed.data);
  if (!bounded(raw)) throw invalidPlan();
  return raw;
}
export function importShotPlan(raw: string): CreativeShotPlan {
  if (!bounded(raw)) throw invalidPlan();
  try { return planSchema.parse(JSON.parse(raw)); } catch { throw invalidPlan(); }
}

type Database = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;
async function acquireDatabase(): Promise<Database> {
  const runtime = await import("../workspace/local-database-runtime");
  await runtime.resetFailedStudioLocalDatabaseOwnership();
  const { requireStudioAtomicKeyValueDatabase } = await import("../storage/studio-local-conditional-writes");
  return requireStudioAtomicKeyValueDatabase(await runtime.acquireStudioLocalDatabase());
}
function keyFor(scope: CreativeImageScope) { return JSON.stringify([scope.ownerId, scope.projectId]); }
function readSaved(raw: string | null, key: string): SavedCreativeShotPlan {
  if (raw === null) return { plan: emptyShotPlan(), revision: null };
  try {
    if (bounded(raw, SHOT_PLAN_BYTES + 4096)) {
      const saved = savedSchema.parse(JSON.parse(raw));
      if (keyFor(saved.scope) === key) return { plan: saved.plan, revision: saved.revision };
    }
  } catch {
    throw invalidPlan();
  }
  throw invalidPlan();
}
function conflict() {
  return new Error(t("다른 화면에서 샷 구성이 바뀌었어요. 초안을 내보낸 뒤 저장본을 다시 열어 주세요.", "The shot plan changed elsewhere. Export this draft and reload the saved plan."));
}

/** 한 행의 원문 CAS로 샷 순서와 모든 지시를 함께 저장한다. 원본 이미지는 이력에서만 읽는다. */
export function createCreativeShotRepository(database: () => Promise<Database> = acquireDatabase) {
  return {
    async load(input: CreativeImageScope, signal?: AbortSignal): Promise<SavedCreativeShotPlan> {
      const key = keyFor(scopeSchema.parse(input));
      signal?.throwIfAborted();
      const db = await database();
      signal?.throwIfAborted();
      const raw = await db.kvGet(namespace, key);
      signal?.throwIfAborted();
      return readSaved(raw, key);
    },
    async save(input: CreativeImageScope, value: SavedCreativeShotPlan, signal?: AbortSignal): Promise<SavedCreativeShotPlan> {
      const scope = scopeSchema.parse(input);
      const key = keyFor(scope);
      const expected = z.string().uuid().nullable().parse(value.revision);
      const plan = importShotPlan(exportShotPlan(value.plan));
      const revision = crypto.randomUUID();
      const raw = JSON.stringify({ scope, revision, plan });
      signal?.throwIfAborted();
      const db = await database();
      signal?.throwIfAborted();
      const before = await db.kvGet(namespace, key);
      signal?.throwIfAborted();
      const previous = readSaved(before, key);
      if (previous.revision !== expected) {
        // 저장은 됐지만 ACK와 직후 재조회까지 누락된 경우 같은 내용을 다시 쓰지 않는다.
        if (previous.revision && exportShotPlan(previous.plan) === exportShotPlan(plan)) return previous;
        throw conflict();
      }
      try {
        if (!await db.kvCompareAndSet(namespace, key, before, raw)) throw conflict();
      } catch (cause) {
        if (await db.kvGet(namespace, key) !== raw) throw cause;
      }
      if (await db.kvGet(namespace, key) !== raw) throw conflict();
      return { plan, revision };
    },
  };
}
export const creativeShotRepository = createCreativeShotRepository();
