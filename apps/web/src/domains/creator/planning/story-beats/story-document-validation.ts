import "./story-production-i18n";
import { z } from "zod";
import { storyNativeStageReferenceSchema } from "./story-native-stage-reference";
import { translateNow } from "@/shared/lib/i18n";
import { STORY_LONG_IMAGE_LIMITS } from "./story-long-image-plan";
import { drawingStyleRecipeSchema } from "../../ai/studio-drawing-style-model";
import type { PlotrDocumentState } from "./story-beat-types";

const text = z.string().max(200_000);
const id = z.string().min(1).max(256);
const number = z.number().finite();
const ids = z.array(id).max(2_000);
const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const image = z.string().max(18 * 1024 * 1024).regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u);
const generatedImage = z.object({
  dataUrl: image, width: number.int().positive().max(16_384), height: number.int().positive().max(16_384),
  model: text, prompt: text, createdAtIso: timestamp, inputFingerprint: text, provider: text.optional(), origin: z.enum(["generated", "imported", "rendered"]).optional(),
});
const style = z.object({
  presetId: z.enum(["rough", "anime", "anime-3d", "watercolor", "bw-manga", "cinematic", "fantasy-photo", "fantasy-illust", "custom"]),
  labelKo: text, lineWeight: number, proportionStyle: z.enum(["sd", "webtoon", "realistic"]),
  coloringTone: z.enum(["cel", "watercolor", "monochrome", "cinematic"]), textureGrain: number,
  backgroundAtmosphere: text, referenceImages: z.array(image).max(3).optional(),
  traitRecipe: drawingStyleRecipeSchema.optional(),
});
const actor = z.object({ id: z.enum(["actor-a", "actor-b"]), labelKo: text, x: number, z: number });
const dialogues = z.array(z.object({ id, speaker: text, text, kind: z.enum(["speech", "narration"]) })).max(500);
const cameraSide = z.enum(["left", "center", "right"]);
const scriptNumber = number.int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional();
const cut = z.object({
  id, orderIndex: number.int().nonnegative(), sceneTitle: text, productionSceneId: id.optional(), actionSummary: text,
  dialogues,
  cameraShot: text, cameraSide, locationName: text,
  emotionBeat: text, tensionScore: number.min(0).max(100), effectLine: z.enum(["none", "focus", "speed", "fall", "flash"]),
  sfxText: text, referencedAssetIds: ids, bubblesApplied: z.boolean(), panelBorderEnabled: z.boolean(),
  panelBorderWidthPx: number.min(0).max(100), renderReady: z.boolean(), compositionBrief: text,
  scenePrompt: text.optional(), originalScenePrompt: text.optional(), sceneEnvironment: text.optional(),
  panelType: z.enum(["normal", "sd", "gag-face", "eye-closeup", "montage", "establishing", "scroll-action"]).optional(),
  isFlashback: z.boolean().optional(), contiSketchDataUrl: image.optional(),
  framingPreset: z.enum(["closeup", "bust", "full", "high-angle"]).optional(),
  lightingMood: z.enum(["sunny", "sunset", "rain", "neon-night"]).optional(),
  durationSec: number.positive().max(3_600).optional(), foreshadowTag: text.optional(),
  blocking3d: z.object({
    actors: z.tuple([actor, actor]),
    cameraAzimuthDeg: number,
    cameraElevationDeg: number,
    focalLengthMm: number.positive(),
    roomPreset: z.enum(["none", "room-studio", "corridor", "rooftop"]).optional(),
    hiddenSurfaces: z.array(z.enum(["ceiling", "south", "west", "east", "north"])).max(5).optional(),
  }).optional(),
  nativeStage: storyNativeStageReferenceSchema.optional(),
  cameraMoveCue: text.optional(), subtitleTimingLabel: text.optional(), generatedImage: generatedImage.optional(),
  referenceCutIds: ids.optional(),
  scriptSource: z.union([text, z.object({ markerNumber: scriptNumber, actionSummary: text, dialogues, raw: text.optional() })]).optional(),
  scriptNumber,
  parsedCamera: z.object({ cameraShot: text, cameraSide, cameraMoveCue: text.optional() }).optional(),
  continuationCutId: id.optional(), panelHeightWeight: number.min(0.25).max(4).optional(),
  importSource: z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/u), fileName: z.string().max(256), width: number.int().positive().max(100_000), height: number.int().positive().max(100_000), rect: z.object({ left: number.int().nonnegative(), top: number.int().nonnegative(), width: number.int().positive(), height: number.int().positive() }).strict() }).strict().optional(),
  imageCrop: z.object({ fit: z.enum(["contain", "cover"]), focusX: number.min(0).max(1), focusY: number.min(0).max(1) }).strict().optional(),
  sourceImages: z.array(generatedImage).max(200).optional(),
}).superRefine((value, ctx) => {
  const source = value.importSource;
  if (!source) return;
  const rect = source.rect;
  const invalid = source.width * source.height > STORY_LONG_IMAGE_LIMITS.maxSourcePixels
    || rect.left + rect.width > source.width || rect.top + rect.height > source.height
    || rect.width > STORY_LONG_IMAGE_LIMITS.maxCropSide || rect.height > STORY_LONG_IMAGE_LIMITS.maxCropSide
    || rect.width * rect.height > STORY_LONG_IMAGE_LIMITS.maxCropPixels
    || (value.generatedImage?.origin === "imported" && (value.generatedImage.width !== rect.width || value.generatedImage.height !== rect.height));
  if (invalid) ctx.addIssue({ code: "custom", path: ["importSource"], message: translateNow("storyProduction.invalidImportSource") });
});
const asset = z.object({
  id, category: z.enum(["character", "location", "prop"]), name: text, visualNote: text,
  swatchOklch: text, costumeOrMaterial: text, sourceProjectLabel: text.optional(),
  referenceImageDataUrl: image.optional(), generatedImage: generatedImage.optional(),
  characterBible: z.object({
    palette: z.object({ hairOklch: text, eyeOklch: text, outfitOklch: text, presetLabelKo: text }),
    expressionLock: z.enum(["calm", "tense", "angry", "smile"]), signatureProp: text, silhouetteRule: text,
  }).optional(),
  originalVisualSnapshot: z.object({ visualNote: text, referenceImageDataUrl: image.optional(), costumeOrMaterial: text, savedAtIso: timestamp }).optional(),
});
const timeline = z.object({
  id, title: text,
  tracks: z.array(z.object({ id, label: text, kind: z.enum(["character", "faction", "plotline", "foreshadow"]), toneToken: text, canvasColorPreset: z.enum(["1", "2", "3", "4", "5", "6"]).optional() })).max(2_000),
  events: z.array(z.object({
    id, title: text, chronologicalOrder: number, eraLabel: text, calendarDateLabel: text,
    narrativeEpisodeOrder: number, narrativeSceneIndex: number, participantTrackIds: ids,
    locationPinId: id.optional(), revealsFactIds: ids.optional(), requiresFactIds: ids.optional(), summary: text.optional(),
  })).max(10_000),
  mapPins: z.array(z.object({ id, mapId: id, label: text, u: number, v: number,
    category: z.enum(["city", "landmark", "faction-hq", "bg3d-scene", "event"]),
    activeFromOrder: number, activeUntilOrder: number.nullable(), linkedBg3dSceneId: id.optional(), linkedEventIds: ids,
  })).max(2_000),
});
const board = z.object({
  rootBoardId: id,
  boards: z.record(id, z.object({ id, parentBoardId: id.nullable(), titleKo: text, summaryKo: text })),
  nodes: z.array(z.object({ id, boardId: id, kind: z.enum(["scene-card", "character-note", "reference-image", "sub-board", "sticky"]),
    titleKo: text, bodyKo: text, x: number, y: number, width: number, height: number, tags: z.array(text).max(200), targetSubBoardId: id.optional(),
    imageDataUrl: image.optional(), assetCategory: z.enum(["character", "location", "prop"]).optional(), lensTag: text.optional(),
  })).max(10_000),
  arrows: z.array(z.object({ id, boardId: id, fromNodeId: id, toNodeId: id, labelKo: text.optional(), curveOffsetPx: number.optional() })).max(20_000),
});

export const storyDocumentSchema = z.object({
  schemaVersion: z.literal(1), projectId: id, title: text, templateId: z.enum(["rofan", "regression-hunter", "campus-romance", "thriller"]).nullable(),
  format: z.enum(["webtoon", "cuttoon", "print-manga", "video-storyboard", "promo-shorts", "ai-drama"]),
  inputMode: z.enum(["script", "webnovel-story"]),
  helper: z.object({ genre: text, targetReader: text, mood: text, scope: z.enum(["oneshot", "series-ep1"]), length: z.enum(["short", "medium", "long"]), trendTags: z.array(text).max(200), logline: text, worldSettingNote: text }),
  rawScript: text, assets: z.array(asset).max(2_000), cuts: z.array(cut).max(2_000),
  artStyle: style, customStylePresets: z.array(style).max(200), panelBorderEnabled: z.boolean(), panelBorderWidthPx: number.min(0).max(100),
  scenes: z.array(z.object({ id, episodeId: id, title: text, body: text, cutNotes: text, orderIndex: number })).max(2_000),
  sceneSnapshots: z.array(z.object({ snapshotId: id, sceneId: id, label: text, capturedAtIso: timestamp, title: text, body: text, cutNotes: text, contentHash: text })).max(10_000),
  codexEntries: z.array(z.object({ id, kind: z.enum(["character", "location", "lore", "item"]), canonical: text, aliases: z.array(text).max(200),
    status: z.enum(["confirmed", "speculative", "deprecated", "quarantined"]), summary: text, voiceTone: text.optional(), paletteOklch: z.array(text).max(200).optional(), lastSeenEpisode: text.optional(),
  })).max(2_000),
  subwayTimeline: timeline, spatialBoard: board, updatedAtIso: timestamp,
}).superRefine((doc, ctx) => {
  for (const [name, values] of [["cuts", doc.cuts], ["assets", doc.assets]] as const) {
    if (new Set(values.map((value) => value.id)).size !== values.length) ctx.addIssue({ code: "custom", path: [name], message: "중복된 문서 항목 ID예요." });
  }
  if (!doc.spatialBoard.boards[doc.spatialBoard.rootBoardId]) ctx.addIssue({ code: "custom", path: ["spatialBoard"], message: "공간 보드 루트가 없어요." });
});

export function validateStoryDocument(value: unknown, expectedProjectId?: string): PlotrDocumentState {
  const document: PlotrDocumentState = storyDocumentSchema.parse(value);
  if (expectedProjectId !== undefined && document.projectId !== (expectedProjectId.trim() || "default")) throw new Error("다른 프로젝트의 콘티예요.");
  return document;
}

/** 객체 키 순서는 무시하지만 컷·대사 배열의 순서는 유지한다. */
export function storyDocumentContentKey(document: PlotrDocumentState): string {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalize(child)]));
    return value;
  };
  const { updatedAtIso: _updatedAtIso, ...content } = document;
  return JSON.stringify(normalize(content));
}
