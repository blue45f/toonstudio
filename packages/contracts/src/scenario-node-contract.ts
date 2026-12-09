import { z } from "zod";

import {
  comfySafeAssetNameSchema,
  comfyWorkflowTemplateIdSchema,
} from "./scenario-comfy-templates";
import {
  CAMERA_FRAMING_RULES, DEFAULT_TONE_STYLE_PROFILES, SCENARIO_GENRE_PRESETS, SCENE_MOOD_TONES, SCENE_TIME_OF_DAY,
  toneStyleProfileSchema, type ScenarioNodeGraphDocument, type ToneStyleProfile,
} from "./scenario-node-types";

export const SCENARIO_GRAPH_MAX_BYTES = 2 * 1024 * 1024;
export const SCENARIO_MAX_SCENES = 200;
export const SCENARIO_MAX_RETAKES = 32;
export const scenarioNodeIdSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/u);
const text = (max: number) => z.string().max(max);
const integer = (max: number) => z.number().int().min(0).max(max);
const positiveOrder = z.number().int().min(1).max(10_000);
const seed = integer(0xffff_ffff);
const version = integer(Number.MAX_SAFE_INTEGER - 1);
const camera = z.enum(CAMERA_FRAMING_RULES);
const target = z.enum(["comfyui-sdxl-controlnet", "managed-t2i-backbone"]);

/** 명시한 문체를 조용히 기본값으로 바꾸지 않고 실제 프로필을 확인한다. */
export function resolveScenarioToneProfile(input: {
  readonly toneProfileId?: string;
  readonly customToneProfile?: ToneStyleProfile;
}): ToneStyleProfile {
  const supplied = input.customToneProfile ? toneStyleProfileSchema.parse(input.customToneProfile) : undefined;
  if (supplied) {
    if (input.toneProfileId && input.toneProfileId !== supplied.id) throw new Error("선택한 문체 ID와 전달한 프로필이 일치하지 않아요.");
    return supplied;
  }
  const selected = input.toneProfileId
    ? DEFAULT_TONE_STYLE_PROFILES.find((profile) => profile.id === input.toneProfileId)
    : DEFAULT_TONE_STYLE_PROFILES[0];
  if (!selected) throw new Error("선택한 문체 프로필을 찾을 수 없어요.");
  return selected;
}
function validateToneSelection(input: { toneProfileId?: string; customToneProfile?: ToneStyleProfile }, ctx: z.RefinementCtx): void {
  try { resolveScenarioToneProfile(input); }
  catch (cause) { ctx.addIssue({ code: "custom", path: ["toneProfileId"], message: cause instanceof Error ? cause.message : "문체 프로필을 확인해 주세요." }); }
}

const character = z.object({ id: scenarioNodeIdSchema, name: text(120).min(1), visualAnchorPrompt: text(4_000), personalityNote: text(2_000), consistencySeed: seed }).strict();
const location = z.object({ id: scenarioNodeIdSchema, name: text(500).min(1), architecturePrompt: text(4_000) }).strict();
const dialogue = z.object({ speaker: text(120).min(1), line: text(8_000).min(1) }).strict();
const beat = z.object({ id: scenarioNodeIdSchema, sceneId: scenarioNodeIdSchema, order: positiveOrder, summary: text(32_000), generatedProse: text(64_000), toneProfileId: scenarioNodeIdSchema }).strict();
const cut = z.object({ id: scenarioNodeIdSchema, sceneId: scenarioNodeIdSchema, order: positiveOrder, cameraRule: camera, directingRuleKo: text(2_000), t2iPrompt: text(64_000), comfyWorkflowTarget: target, consistencyScore: z.number().min(0).max(1), refinementLoopsRun: integer(3) }).strict();
const retake = z.object({ versionIndex: integer(SCENARIO_MAX_RETAKES - 1), seed, videoPrompt: text(64_000), cameraMotion: z.enum(["zoom-in", "zoom-out", "pan-left", "pan-right", "shake", "static"]), durationSec: z.number().min(0.1).max(60), adopted: z.boolean() }).strict();
const shot = z.object({ id: scenarioNodeIdSchema, sceneId: scenarioNodeIdSchema, cutId: scenarioNodeIdSchema, order: positiveOrder, generationMode: z.enum(["T2V", "I2V"]), activeRetakeIndex: integer(SCENARIO_MAX_RETAKES - 1), retakes: z.array(retake).min(1).max(SCENARIO_MAX_RETAKES) }).strict();
const scene = z.object({ id: scenarioNodeIdSchema, sceneNumber: positiveOrder, title: text(500), locationId: scenarioNodeIdSchema, locationName: text(500).min(1), timeOfDay: z.enum(SCENE_TIME_OF_DAY), mood: z.enum(SCENE_MOOD_TONES), characterIds: z.array(scenarioNodeIdSchema).max(200), actionLines: z.array(text(8_000)).max(300), dialogues: z.array(dialogue).max(300), beats: z.array(beat).min(1).max(32), cuts: z.array(cut).min(1).max(32), shots: z.array(shot).min(1).max(32) }).strict();
const edge = z.object({ fromId: scenarioNodeIdSchema, toId: scenarioNodeIdSchema, relation: z.enum(["located-in", "features-character", "expands-to-beat", "renders-cut", "directs-shot"]) }).strict();

export const scenarioNodeGraphDocumentSchema: z.ZodType<ScenarioNodeGraphDocument> = z.object({
  sourceText: text(250_000), projectId: scenarioNodeIdSchema, title: text(120).min(1), genre: z.enum(SCENARIO_GENRE_PRESETS),
  synopsis: text(20_000), worldSetting: text(20_000), characters: z.array(character).min(1).max(200),
  locations: z.array(location).min(1).max(SCENARIO_MAX_SCENES), scenes: z.array(scene).min(1).max(SCENARIO_MAX_SCENES),
  edges: z.array(edge).max(10_000),
  ipCertificate: z.object({ ipOwnerRole: z.literal("unknown"), scenarioDerived: z.literal(true), imageOwnership: z.literal("unknown"), videoOwnership: z.literal("unknown"), statementKo: text(1_000).min(1) }).strict(),
}).strict().superRefine((graph, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: "custom", message });
  if (new TextEncoder().encode(JSON.stringify(graph)).byteLength > SCENARIO_GRAPH_MAX_BYTES) fail("시나리오 그래프는 UTF-8 2MiB 이하로 저장해 주세요.");
  const ids = new Set<string>();
  const register = (id: string) => { if (ids.has(id)) fail("그래프 노드 ID가 중복됐어요."); ids.add(id); };
  const characters = new Set(graph.characters.map((item) => item.id));
  const locations = new Map(graph.locations.map((item) => [item.id, item.name]));
  graph.characters.forEach((item) => register(item.id)); graph.locations.forEach((item) => register(item.id));
  const sceneNumbers = new Set<number>(); const required = new Set<string>();
  const link = (from: string, to: string, relation: string) => required.add(`${from}|${to}|${relation}`);
  for (const item of graph.scenes) {
    register(item.id);
    if (sceneNumbers.has(item.sceneNumber)) fail("씬 번호가 중복됐어요.");
    sceneNumbers.add(item.sceneNumber);
    if (locations.get(item.locationId) !== item.locationName) fail("씬의 장소 참조가 일치하지 않아요.");
    link(item.locationId, item.id, "located-in");
    if (new Set(item.characterIds).size !== item.characterIds.length || item.characterIds.some((id) => !characters.has(id))) fail("씬의 등장인물 참조가 올바르지 않아요.");
    item.characterIds.forEach((id) => link(id, item.id, "features-character"));
    const cutIds = new Set(item.cuts.map((node) => node.id));
    for (const [nodes, relation] of [[item.beats, "expands-to-beat"], [item.cuts, "renders-cut"]] as const) {
      const orders = new Set<number>();
      for (const node of nodes) { register(node.id); if (node.sceneId !== item.id || orders.has(node.order)) fail("하위 노드의 씬·순서 참조가 올바르지 않아요."); orders.add(node.order); link(item.id, node.id, relation); }
    }
    const orders = new Set<number>();
    for (const node of item.shots) {
      register(node.id);
      if (node.sceneId !== item.id || !cutIds.has(node.cutId) || orders.has(node.order)) fail("샷의 씬·컷·순서 참조가 올바르지 않아요.");
      orders.add(node.order); link(node.cutId, node.id, "directs-shot");
      if (node.activeRetakeIndex >= node.retakes.length || node.retakes.some((take, index) => take.versionIndex !== index || take.adopted !== (index === node.activeRetakeIndex))) fail("리테이크 선택과 버전 순서가 일치하지 않아요.");
    }
  }
  if (ids.size > 5_000) fail("시나리오 노드는 5,000개 이하로 나누어 저장해 주세요.");
  const actual = new Set(graph.edges.map((item) => `${item.fromId}|${item.toId}|${item.relation}`));
  if (actual.size !== graph.edges.length || actual.size !== required.size || [...actual].some((item) => !required.has(item))) fail("그래프 연결이 실제 노드 참조와 일치하지 않아요.");
});

export const scenarioNodeSaveProjectRequestSchema = z.object({ graph: scenarioNodeGraphDocumentSchema, expectedRevision: version }).strict();
export const scenarioNodeProjectResponseSchema = z.object({ graph: scenarioNodeGraphDocumentSchema, revision: version.min(1), updatedAtIso: z.string().datetime() }).strict();
export type ScenarioNodeProjectResponse = z.infer<typeof scenarioNodeProjectResponseSchema>;
export const scenarioNodeProjectListResponseSchema = z.object({ projects: z.array(z.object({ projectId: scenarioNodeIdSchema, title: text(120).min(1), revision: version.min(1), updatedAtIso: z.string().datetime() }).strict()).max(100) }).strict();
export type ScenarioNodeProjectListResponse = z.infer<typeof scenarioNodeProjectListResponseSchema>;
const mutation = z.object({ projectId: scenarioNodeIdSchema, expectedRevision: version.min(1) });
export const scenarioNodeParseRequestSchema = z.object({ title: text(120).trim().min(1).default("새 시나리오 프로젝트"), rawScenarioText: text(250_000).trim().min(1), genre: z.enum(SCENARIO_GENRE_PRESETS).optional(), toneProfileId: scenarioNodeIdSchema.optional(), customToneProfile: toneStyleProfileSchema.optional(), defaultCameraRule: camera.optional(), directingRuleKo: text(300).optional() }).strict().superRefine(validateToneSelection);
export const scenarioNodeSynopsisRequestSchema = z.object({ synopsisText: text(20_000).trim().min(1), genre: z.enum(SCENARIO_GENRE_PRESETS).optional() }).strict();
export const scenarioNodeChatEditRequestSchema = mutation.extend({ chatInstruction: text(600).trim().min(1), explicitSceneNumber: positiveOrder.optional(), toneProfileId: scenarioNodeIdSchema.optional(), customToneProfile: toneStyleProfileSchema.optional() }).strict().superRefine(validateToneSelection);
export const scenarioNodeWriterRequestSchema = mutation.extend({ toneProfileId: scenarioNodeIdSchema.optional(), customToneProfile: toneStyleProfileSchema.optional() }).strict().superRefine(validateToneSelection);
export const scenarioNodeContiRequestSchema = mutation.extend({ cameraRule: camera.optional(), directingRuleKo: text(300).optional(), comfyWorkflowTarget: target.optional() }).strict();
export const scenarioNodeRetakeRequestSchema = z.discriminatedUnion("action", [mutation.extend({ shotId: scenarioNodeIdSchema, action: z.literal("append"), variationNoteKo: text(200).optional() }).strict(), mutation.extend({ shotId: scenarioNodeIdSchema, action: z.literal("select"), versionIndex: integer(SCENARIO_MAX_RETAKES - 1) }).strict()]);
export const scenarioNodeDispatchRequestSchema = mutation.extend({
  cutId: scenarioNodeIdSchema,
  templateId: comfyWorkflowTemplateIdSchema.optional(),
  controlNetName: comfySafeAssetNameSchema.optional(),
  guideImageName: comfySafeAssetNameSchema.optional(),
  faceReferenceImageName: comfySafeAssetNameSchema.optional(),
  wanUnetName: comfySafeAssetNameSchema.optional(),
}).strict();
/** JSON 본문 16MiB 안에서 여유 있게 전송한다. 브라우저 직접 업로드의 16MB 제한과 별개다. */
export const SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const scenarioNodeComfyUploadRequestSchema = mutation.extend({
  fileName: z.string().min(1).max(240).regex(/^[^/\\\p{Cc}]+$/u, "파일 이름에 경로나 제어 문자를 넣을 수 없어요."),
  imageBase64: z.string().min(4).max(Math.ceil(SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/u, "이미지는 base64로 보내야 해요.")
    .refine((value) => value.length % 4 === 0, "이미지 base64 길이가 올바르지 않아요."),
}).strict();
export const scenarioNodeIdempotencyKeySchema = z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/u);
export const scenarioNodeDispatchResponseSchema = z.object({ requestId: scenarioNodeIdSchema, state: z.enum(["submitting", "accepted", "unknown"]), promptId: text(200).min(1).regex(/^[A-Za-z0-9_-]+$/u).nullable(), origin: text(2_048).url().nullable(), replayed: z.boolean(), receiptStored: z.boolean() }).strict().superRefine((receipt, ctx) => {
  if ((receipt.state === "accepted") !== (receipt.promptId !== null && receipt.origin !== null) || ((receipt.promptId === null) !== (receipt.origin === null))) ctx.addIssue({ code: "custom", message: "실행 상태와 제공자 영수증이 일치하지 않아요." });
});
export type ScenarioNodeDispatchResponse = z.infer<typeof scenarioNodeDispatchResponseSchema>;
