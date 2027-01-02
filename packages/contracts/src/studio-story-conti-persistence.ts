import { z } from "zod";

/**
 * 기획 콘티 문서의 서버 저장 계약.
 *
 * 웹 콘티 문서(`PlotrDocumentState`)의 검증 규칙을 그대로 옮긴 것이다.
 * 기기 문서와 인메모리 타입은 이미지를 dataUrl로 유지하고, 외부화는
 * 동기화 경계에서만 일어난다. 서버 문서의 이미지 자리는 내용 주소
 * 참조 객체로 교체되며, 실제 바이트는 오브젝트 스토리지에 둔다.
 *
 * 읽기는 레거시 저장 문서 보호를 위해 dataUrl과 참조 객체의 합집합을
 * 허용한다. 쓰기는 참조 객체만 허용하고 서비스가 강제한다. 레거시
 * 문서를 읽은 클라이언트는 이미지를 업로드해 다음 저장에서 참조
 * 문서로 전환한다. 문서 직렬화 상한은 참조 문서의 본문 상한으로
 * 남는다. 이미지가 빠져 있어 본문만으로는 상한에 닿기 어렵다.
 */

export const STUDIO_STORY_CONTI_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;
/** 콘티 이미지 한 장의 상한. 기기 문서의 dataUrl 상한(18 MiB 문자열)과 맞춘다. */
export const STUDIO_STORY_CONTI_IMAGE_MAX_BYTES = 16 * 1024 * 1024;
/**
 * 프로젝트당 콘티 이미지 총량 쿼터(결정, 2027-01-02).
 * 컷·자산 상한(각 2,000)과 장당 상한만으로는 총량이 무한히 커지므로
 * 프로젝트 이름공간 단위로 512 MiB·2,000장을 함께 강제한다.
 */
export const STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_BYTES = 512 * 1024 * 1024;
export const STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_COUNT = 2_000;

export const StudioStoryContiImageRefSchema = z.object({
  kind: z.literal("toonstudio.conti-image-ref"),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  contentType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  byteLength: z.number().int().min(1).max(STUDIO_STORY_CONTI_IMAGE_MAX_BYTES),
  width: z.number().int().positive().max(16_384).optional(),
  height: z.number().int().positive().max(16_384).optional(),
}).strict();
export type StudioStoryContiImageRef = z.infer<
  typeof StudioStoryContiImageRefSchema
>;

const contiImageDataUrl = z.string().max(18 * 1024 * 1024)
  .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u);
/** 서버 문서 이미지 자리. 레거시 dataUrl 또는 외부화 참조 객체. */
const contiImageValue = z.union([
  contiImageDataUrl,
  StudioStoryContiImageRefSchema,
]);
export type StudioStoryContiImageValue = z.infer<typeof contiImageValue>;

export function isStudioStoryContiImageRef(
  value: StudioStoryContiImageValue,
): value is StudioStoryContiImageRef {
  return typeof value !== "string";
}

const spatialStoryBoardSchema = z.object({
  rootBoardId: z.string().min(1).max(256),
  boards: z.record(
    z.string().min(1).max(256),
    z.object({
      id: z.string().min(1).max(256),
      parentBoardId: z.string().min(1).max(256).nullable(),
      titleKo: z.string().max(200_000),
      summaryKo: z.string().max(200_000),
    }),
  ),
  nodes: z.array(z.object({
    id: z.string().min(1).max(256),
    boardId: z.string().min(1).max(256),
    kind: z.enum(["scene-card", "character-note", "reference-image", "sub-board", "sticky"]),
    titleKo: z.string().max(200_000),
    bodyKo: z.string().max(200_000),
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite(),
    height: z.number().finite(),
    tags: z.array(z.string().max(200_000)).max(200),
    targetSubBoardId: z.string().min(1).max(256).optional(),
    imageDataUrl: contiImageValue.optional(),
    assetCategory: z.enum(["character", "location", "prop"]).optional(),
    lensTag: z.string().max(200_000).optional(),
  })).max(10_000),
  arrows: z.array(z.object({
    id: z.string().min(1).max(256),
    boardId: z.string().min(1).max(256),
    fromNodeId: z.string().min(1).max(256),
    toNodeId: z.string().min(1).max(256),
    labelKo: z.string().max(200_000).optional(),
    curveOffsetPx: z.number().finite().optional(),
  })).max(20_000),
});

const storyNativeStageReferenceSchema = z.object({
  kind: z.literal("toonstudio.story-native-stage-reference"),
  version: z.literal(1),
  captureId: z.string().uuid(),
  cutId: z.string().min(1).max(256),
  recordHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  compositeHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
}).strict();

const drawingStyleTrait = z.string().trim().max(90);
const drawingStyleRecipeSchema = z.object({
  name: z.string().trim().min(1).max(48),
  line: drawingStyleTrait,
  figure: drawingStyleTrait,
  color: drawingStyleTrait,
  texture: drawingStyleTrait,
  background: drawingStyleTrait,
  lookId: z.enum([
    "pen-drawing", "sumi-e-webtoon", "classic-manga",
    "american-comic", "noir", "golden-hour",
  ]).optional(),
  contrastOffset: z.number().int().min(-50).max(50).optional(),
  visualProfile: z.object({
    lineWeight: z.number().finite().min(0).max(12),
    proportionStyle: z.enum(["sd", "webtoon", "realistic"]),
    coloringTone: z.enum(["cel", "watercolor", "monochrome", "cinematic"]),
    textureGrain: z.number().finite().min(0).max(100),
    backgroundAtmosphere: z.string().trim().max(180),
  }).strict().optional(),
}).refine(
  (recipe) => Boolean(recipe.lookId)
    || [recipe.line, recipe.figure, recipe.color, recipe.texture, recipe.background]
      .some((value) => value.length > 0),
);

const STORY_LONG_IMAGE_LIMITS = {
  maxSourcePixels: 50_000_000,
  maxCropPixels: 16_777_216,
  maxCropSide: 16_384,
} as const;

const text = z.string().max(200_000);
const id = z.string().min(1).max(256);
const number = z.number().finite();
const ids = z.array(id).max(2_000);
const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const image = contiImageValue;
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
  dialogues, reactionBaseline: text.optional(),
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
  if (invalid) ctx.addIssue({ code: "custom", path: ["importSource"], message: "가져온 이미지 범위가 올바르지 않아요." });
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
export const StudioStoryContiDocumentSchema = z.object({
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
  subwayTimeline: timeline, spatialBoard: spatialStoryBoardSchema, updatedAtIso: timestamp,
}).superRefine((doc, ctx) => {
  for (const [name, values] of [["cuts", doc.cuts], ["assets", doc.assets]] as const) {
    if (new Set(values.map((value) => value.id)).size !== values.length) ctx.addIssue({ code: "custom", path: [name], message: "중복된 문서 항목 ID예요." });
  }
  if (!doc.spatialBoard.boards[doc.spatialBoard.rootBoardId]) ctx.addIssue({ code: "custom", path: ["spatialBoard"], message: "공간 보드 루트가 없어요." });
}).superRefine((doc, ctx) => {
  const bytes = new TextEncoder().encode(JSON.stringify(doc)).byteLength;
  if (bytes > STUDIO_STORY_CONTI_DOCUMENT_MAX_BYTES) {
    ctx.addIssue({
      code: "custom",
      message: "콘티 문서 본문은 8 MiB 이하로만 서버에 저장할 수 있어요. 원고·장면 본문을 줄여 주세요.",
    });
  }
});

export type StudioStoryContiDocument = z.infer<typeof StudioStoryContiDocumentSchema>;

/** 서버에 문서가 없을 때 돌려주는 빈 콘티. 클라이언트 빈 문서와 같은 모양이다. */
export function emptyStudioStoryContiDocument(projectId: string): StudioStoryContiDocument {
  const normalized = projectId.trim() || "default";
  return {
    schemaVersion: 1,
    projectId: normalized,
    title: "새 이야기 콘티",
    templateId: null,
    format: "webtoon",
    inputMode: "script",
    helper: {
      genre: "로판",
      targetReader: "20대 독자",
      mood: "몰입감 있게",
      scope: "series-ep1",
      length: "medium",
      trendTags: [],
      logline: "",
      worldSettingNote: "",
    },
    rawScript: "",
    assets: [],
    cuts: [],
    artStyle: {
      presetId: "anime",
      labelKo: "애니 웹툰",
      lineWeight: 2,
      proportionStyle: "webtoon",
      coloringTone: "cel",
      textureGrain: 10,
      backgroundAtmosphere: "또렷한 셀 채색과 선명한 역광",
    },
    customStylePresets: [],
    panelBorderEnabled: true,
    panelBorderWidthPx: 3,
    scenes: [],
    sceneSnapshots: [],
    codexEntries: [],
    subwayTimeline: {
      id: `tl-${normalized}`,
      title: "작품 이중 타임라인",
      tracks: [],
      events: [],
      mapPins: [],
    },
    spatialBoard: {
      rootBoardId: "board-root",
      boards: {
        "board-root": {
          id: "board-root",
          parentBoardId: null,
          titleKo: "작품 공간 스토리보드",
          summaryKo: "에피소드, 캐릭터, 레퍼런스를 자유롭게 배치하는 무한 공간 보드",
        },
      },
      nodes: [],
      arrows: [],
    },
    updatedAtIso: new Date(0).toISOString(),
  };
}

/** 객체 키 순서와 저장 시각을 제외하고 실제 콘티 내용만 비교한다. */
export function studioStoryContiCompareJson(document: StudioStoryContiDocument): string {
  const { updatedAtIso: _ignored, ...content } = document;
  return JSON.stringify(content, (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

/** 기본 빈 문서와 동일할 때만 안전하게 서버 정본을 적용할 수 있다. */
export function isEmptyStudioStoryContiDocument(
  document: StudioStoryContiDocument,
): boolean {
  return studioStoryContiCompareJson(document) ===
    studioStoryContiCompareJson(emptyStudioStoryContiDocument(document.projectId));
}

/**
 * 문서 안 이미지 자리 8곳의 값을 모두 모은다.
 * 컷 생성·원본·스케치, 자산 참조·생성·원본 스냅샷, 화풍 참조,
 * 공간 보드 노드가 대상이다. 동기화 경계 변환과 서버 검증이 같은
 * 목록을 써야 한 곳이라도 빠뜨려 dataUrl이 서버에 남지 않는다.
 */
export function collectStudioStoryContiImageValues(
  document: StudioStoryContiDocument,
): readonly StudioStoryContiImageValue[] {
  const values: StudioStoryContiImageValue[] = [];
  const push = (value: StudioStoryContiImageValue | undefined) => {
    if (value !== undefined) values.push(value);
  };
  for (const cut of document.cuts) {
    push(cut.generatedImage?.dataUrl);
    for (const source of cut.sourceImages ?? []) push(source.dataUrl);
    push(cut.contiSketchDataUrl);
  }
  for (const asset of document.assets) {
    push(asset.referenceImageDataUrl);
    push(asset.generatedImage?.dataUrl);
    push(asset.originalVisualSnapshot?.referenceImageDataUrl);
  }
  for (const reference of document.artStyle.referenceImages ?? []) {
    push(reference);
  }
  for (const preset of document.customStylePresets) {
    for (const reference of preset.referenceImages ?? []) push(reference);
  }
  for (const node of document.spatialBoard.nodes) push(node.imageDataUrl);
  return values;
}

/** 문서가 참조하는 이미지 참조 객체를 digest 기준으로 중복 없이 모은다. */
export function collectStudioStoryContiImageRefs(
  document: StudioStoryContiDocument,
): readonly StudioStoryContiImageRef[] {
  const byDigest = new Map<string, StudioStoryContiImageRef>();
  for (const value of collectStudioStoryContiImageValues(document)) {
    if (isStudioStoryContiImageRef(value) && !byDigest.has(value.digest)) {
      byDigest.set(value.digest, value);
    }
  }
  return [...byDigest.values()];
}

/** 레거시 dataUrl 이미지가 하나라도 남아 있는지 확인한다. */
export function hasStudioStoryContiInlineImage(
  document: StudioStoryContiDocument,
): boolean {
  return collectStudioStoryContiImageValues(document).some(
    (value) => typeof value === "string",
  );
}
