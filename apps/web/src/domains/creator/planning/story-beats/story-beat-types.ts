/**
 * Plotr 스토리 아틀리에 클린룸 핵심 데이터 모델.
 *
 * 공개 가이드/화면 관찰(REA Evidence)에서 도출한 제작 흐름(아이디어→대본→컷 분해→
 * 인물·배경·소품 일관성 고정→말풍선·효과·화풍→원고 인계)을 ToonStudio 도메인 계약에
 * 맞춰 100% 자체 타입으로 정의한다.
 */
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import type { SpatialStoryBoardDocument } from "../studio-spatial-story-board-canvas";
import type {
  CodexEntityEntry,
  SceneSnapshotRecord,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";

import type { DrawingStyleRecipe } from "../../ai/studio-drawing-style-model";
import type { StoryImageCrop } from "./story-image-crop";
import type { StoryLongImageSource, StoryImageRect } from "./story-long-image-plan";
import type { StoryNativeStageReference } from "./story-native-stage-reference";
import type { StoryAssetVisualSnapshot } from "./story-asset-snapshot-vault";

export type PlotrOutputFormat =
  | "webtoon"
  | "cuttoon"
  | "print-manga"
  | "video-storyboard"
  | "promo-shorts"
  | "ai-drama";

export interface StoryThreeDBlockingActor {
  readonly id: "actor-a" | "actor-b";
  readonly labelKo: string;
  readonly x: number;
  readonly z: number;
}

export type StoryThreeDRoomPresetId = "none" | "room-studio" | "corridor" | "rooftop";

export type StoryThreeDCutawaySurface = "ceiling" | "south" | "west" | "east" | "north";

export type StoryWorkflowStageFilter = "all" | "script" | "assets" | "cuts" | "output";

export interface StoryThreeDBlockingState {
  readonly actors: readonly [StoryThreeDBlockingActor, StoryThreeDBlockingActor];
  readonly cameraAzimuthDeg: number;
  readonly cameraElevationDeg: number;
  readonly focalLengthMm: number;
  readonly roomPreset?: StoryThreeDRoomPresetId;
  readonly hiddenSurfaces?: readonly StoryThreeDCutawaySurface[];
}

export type PlotrInputMode = "script" | "webnovel-story";

export type PlotrGenreTemplateId =
  | "rofan"
  | "regression-hunter"
  | "campus-romance"
  | "thriller";

export type PlotrDraftLength = "short" | "medium" | "long";
export type PlotrStoryScope = "oneshot" | "series-ep1";
export type PlotrAssetCategory = "character" | "location" | "prop";
export type PlotrEffectLineKind = "none" | "focus" | "speed" | "fall" | "flash";

export type PlotrArtStylePresetId =
  | "rough"
  | "anime"
  | "anime-3d"
  | "watercolor"
  | "bw-manga"
  | "cinematic"
  | "fantasy-photo"
  | "fantasy-illust"
  | "custom";

export type PlotrCameraSide = "left" | "center" | "right";

export type PlotrCameraFramingId = "closeup" | "bust" | "full" | "high-angle";

export type PlotrLightingMoodId = "sunny" | "sunset" | "rain" | "neon-night";

export type PlotrExpressionLockId = "calm" | "tense" | "angry" | "smile";

export interface PlotrCharacterPalette {
  readonly hairOklch: string;
  readonly eyeOklch: string;
  readonly outfitOklch: string;
  readonly presetLabelKo: string;
}

export interface PlotrCharacterBibleSpec {
  readonly palette: PlotrCharacterPalette;
  readonly expressionLock: PlotrExpressionLockId;
  readonly signatureProp: string;
  readonly silhouetteRule: string;
}

/** 실제 공급자 결과의 원본과 생성 입력을 함께 보존한다. */
export interface StoryCutImage {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly model: string;
  readonly prompt: string;
  readonly createdAtIso: string;
  readonly inputFingerprint: string;
  readonly provider?: string;
  /** 없으면 기존 생성 이미지다. 가져온 원고와 네이티브 렌더는 AI 생성 이력으로 표시하지 않는다. */
  readonly origin?: "generated" | "imported" | "rendered";
}

export interface PlotrConsistencyAsset {
  readonly id: string;
  readonly category: PlotrAssetCategory;
  readonly name: string;
  /** 비어 있으면 플로터 스타일의 빈 슬롯(+) 상태로 표시된다. */
  readonly visualNote: string;
  /** OKLCH 시맨틱 포인트 토큰(예: oklch(0.66 0.16 250)). */
  readonly swatchOklch: string;
  readonly costumeOrMaterial: string;
  readonly sourceProjectLabel?: string;
  /** 인물 카테고리 전용 일관성 바이블 설정(옵션 — 기존 스키마 v1 문서와 100% 호환). */
  readonly characterBible?: PlotrCharacterBibleSpec;
  /** 직접 첨부한 참조 이미지 DataURL(옵션). */
  readonly referenceImageDataUrl?: string;
  readonly generatedImage?: StoryCutImage;
  /** 외형 덮어쓰기·초기화 직전 보존된 원래 외형 스냅샷(30일 복원용, 옵션). */
  readonly originalVisualSnapshot?: StoryAssetVisualSnapshot;
}

export interface PlotrCutDialogue {
  readonly id: string;
  readonly speaker: string;
  readonly text: string;
  readonly kind: "speech" | "narration";
}

export interface PlotrLegacyCutScriptSource {
  readonly markerNumber?: number;
  readonly actionSummary: string;
  readonly dialogues: readonly PlotrCutDialogue[];
  readonly raw?: string;
}

export type StoryCutPanelType =
  | "normal"
  | "sd"
  | "gag-face"
  | "eye-closeup"
  | "montage"
  | "establishing"
  | "scroll-action";

export type StoryScriptAnalysisDepth = "concise" | "detailed";

export const STORY_CUT_PANEL_TYPE_LABELS: Readonly<Record<StoryCutPanelType, string>> =
  Object.freeze({
    normal: "보통 컷",
    sd: "SD(치비) 컷",
    "gag-face": "개그 표정 컷",
    "eye-closeup": "눈 클로즈업",
    montage: "요약 몽타주",
    establishing: "공간 설정 컷",
    "scroll-action": "세로 연속 액션",
  });

export interface PlotrCutCard {
  readonly id: string;
  readonly orderIndex: number;
  readonly sceneTitle: string;
  /** 분량을 늘릴 때 넣은 반응 컷의 초기 연출. 직접 수정한 컷은 자동으로 걷어내지 않는다. */
  readonly reactionBaseline?: string;
  readonly productionSceneId?: string;
  readonly actionSummary: string;
  readonly dialogues: readonly PlotrCutDialogue[];
  readonly cameraShot: string;
  readonly cameraSide: PlotrCameraSide;
  readonly locationName: string;
  readonly emotionBeat: string;
  /** 0..100 서사 텐션 점수 — 텐션 곡선 SVG 차트에 직결된다. */
  readonly tensionScore: number;
  readonly effectLine: PlotrEffectLineKind;
  readonly sfxText: string;
  readonly referencedAssetIds: readonly string[];
  readonly bubblesApplied: boolean;
  readonly panelBorderEnabled: boolean;
  readonly panelBorderWidthPx: number;
  readonly renderReady: boolean;
  readonly compositionBrief: string;
  /** 장면별 구체 시각 묘사 프롬프트(옵션 — 편집·강화·원본 복원 지원). */
  readonly scenePrompt?: string;
  /** 최초 분석 시점의 장면 프롬프트 원본(옵션 — 1클릭 되돌리기 기준). */
  readonly originalScenePrompt?: string;
  /** 같은 장면 컷들이 공유하는 시간대·날씨·빛 환경 고정값(옵션). */
  readonly sceneEnvironment?: string;
  /** 웹툰·콘티 컷 연출 유형(옵션 — 기본값 normal). */
  readonly panelType?: StoryCutPanelType;
  /** 회상 장면 여부(옵션 — 기본값 false). */
  readonly isFlashback?: boolean;
  /** 다중 손그림 콘티 분석에서 잘라낸 원본 러프 스케치 참조 DataURL(옵션). */
  readonly contiSketchDataUrl?: string;
  /** 비주얼 프리뷰 구도 프리셋(옵션 — 없으면 cameraShot에서 결정론 추론). */
  readonly framingPreset?: PlotrCameraFramingId;
  /** 비주얼 프리뷰 조명 무드(옵션 — 없으면 장면/세계관 문맥에서 결정론 추론). */
  readonly lightingMood?: PlotrLightingMoodId;
  readonly durationSec?: number;
  readonly foreshadowTag?: string;
  /** 3D 구도 선행 배치 상태(옵션 — 기존 스키마 v1 문서와 100% 호환). */
  readonly blocking3d?: StoryThreeDBlockingState;
  /** 실제 네이티브 3D 캡처의 기기 저장·원고 복구 영수증. */
  readonly nativeStage?: StoryNativeStageReference;
  /** 영상·쇼츠·드라마용 카메라 무브 지시(옵션). */
  readonly cameraMoveCue?: string;
  /** 드라마·영상 자막 타이밍 표시(옵션). */
  readonly subtitleTimingLabel?: string;
  readonly generatedImage?: StoryCutImage;
  readonly referenceCutIds?: readonly string[];
  /** 바로 이전 실제 이미지를 다음 장면 생성에 전달한다. */
  readonly continuationCutId?: string;
  /** 원본 비율 대비 패널 높이. 원본 픽셀은 바꾸지 않는다. */
  readonly panelHeightWeight?: number;
  readonly imageCrop?: StoryImageCrop;
  readonly importSource?: StoryLongImageSource & { readonly rect: StoryImageRect };
  /** 컷 병합 뒤에도 제거된 컷의 생성 원본을 보존한다. */
  readonly sourceImages?: readonly StoryCutImage[];
  /** 재분해 시 원문과 수동 편집을 구별하기 위한 원문 조각. */
  readonly scriptSource?: string | PlotrLegacyCutScriptSource;
  /** 사용자가 원문에 명시한 컷 번호. 배열 순서로 추정하지 않는다. */
  readonly scriptNumber?: number;
  /** 분해 직후의 카메라 값. 다음 재분해 때 직접 수정한 필드를 구별한다. */
  readonly parsedCamera?: Pick<PlotrCutCard, "cameraShot" | "cameraSide" | "cameraMoveCue">;
}

export interface PlotrArtStyleDna {
  readonly presetId: PlotrArtStylePresetId;
  readonly labelKo: string;
  readonly lineWeight: number;
  readonly proportionStyle: "sd" | "webtoon" | "realistic";
  readonly coloringTone: "cel" | "watercolor" | "monochrome" | "cinematic";
  readonly textureGrain: number;
  readonly backgroundAtmosphere: string;
  readonly referenceImages?: readonly string[];
  readonly traitRecipe?: DrawingStyleRecipe;
}

export interface PlotrScriptHelperConfig {
  readonly genre: string;
  readonly targetReader: string;
  readonly mood: string;
  readonly scope: PlotrStoryScope;
  readonly length: PlotrDraftLength;
  readonly trendTags: readonly string[];
  readonly logline: string;
  readonly worldSettingNote: string;
}

export interface PlotrBatchQueueState {
  readonly active: boolean;
  readonly cancelled: boolean;
  readonly phase: "idle" | "resolving-assets" | "building-cuts" | "done" | "cancelled";
  readonly pendingAssetIds: readonly string[];
  readonly queuedCutIds: readonly string[];
  readonly completedCutIds: readonly string[];
  readonly concurrency: number;
  readonly statusMessageKo: string;
}

export interface PlotrReverseShotWarning {
  readonly cutId: string;
  readonly previousCutId: string;
  readonly locationName: string;
  readonly messageKo: string;
}

export interface PlotrDocumentState {
  readonly schemaVersion: 1;
  readonly projectId: string;
  readonly title: string;
  readonly templateId: PlotrGenreTemplateId | null;
  readonly format: PlotrOutputFormat;
  readonly inputMode: PlotrInputMode;
  readonly helper: PlotrScriptHelperConfig;
  readonly rawScript: string;
  readonly assets: readonly PlotrConsistencyAsset[];
  readonly cuts: readonly PlotrCutCard[];
  readonly artStyle: PlotrArtStyleDna;
  readonly customStylePresets: readonly PlotrArtStyleDna[];
  readonly panelBorderEnabled: boolean;
  readonly panelBorderWidthPx: number;
  readonly scenes: readonly ScriptSceneCard[];
  readonly sceneSnapshots: readonly SceneSnapshotRecord[];
  readonly codexEntries: readonly CodexEntityEntry[];
  readonly subwayTimeline: DualSubwayTimelineDocument;
  readonly spatialBoard: SpatialStoryBoardDocument;
  readonly updatedAtIso: string;
}

export const PLOTR_FORMAT_META: Readonly<
  Record<
    PlotrOutputFormat,
    {
      readonly labelKo: string;
      readonly shortKo: string;
      readonly hintKo: string;
      readonly aspectLabel: string;
      readonly aspectRatioCode: string;
      readonly resolutionLabel: string;
    }
  >
> = Object.freeze({
  webtoon: Object.freeze({
    labelKo: "웹툰 콘티",
    shortKo: "웹툰",
    hintKo: "세로 스크롤 호흡에 맞춰 컷과 여백을 나눠요.",
    aspectLabel: "세로 스크롤",
    aspectRatioCode: "9:24",
    resolutionLabel: "800×2133",
  }),
  cuttoon: Object.freeze({
    labelKo: "컷만화",
    shortKo: "컷만화",
    hintKo: "1:1 정사각·4컷 호흡으로 짧은 장면을 또렷하게 끊어요.",
    aspectLabel: "1:1 · 4컷",
    aspectRatioCode: "1:1",
    resolutionLabel: "1080×1080",
  }),
  "print-manga": Object.freeze({
    labelKo: "출판만화 콘티",
    shortKo: "출판만화",
    hintKo: "쪽과 칸 단위로 단행본 페이지 구성을 정리해요.",
    aspectLabel: "쪽 · 칸",
    aspectRatioCode: "B5",
    resolutionLabel: "182×257mm",
  }),
  "video-storyboard": Object.freeze({
    labelKo: "영상 스토리보드",
    shortKo: "영상",
    hintKo: "샷 크기·앵글·재생 시간(초)을 영상 문법으로 정리해요.",
    aspectLabel: "16:9 · 샷",
    aspectRatioCode: "16:9",
    resolutionLabel: "1920×1080",
  }),
  "promo-shorts": Object.freeze({
    labelKo: "홍보 애니 쇼츠",
    shortKo: "홍보 쇼츠",
    hintKo: "9:16 세로 화면에서 훅→클라이맥스→CTA를 2.0~3.5초 호흡으로 전개해요.",
    aspectLabel: "9:16 · 세로 쇼츠",
    aspectRatioCode: "9:16",
    resolutionLabel: "1080×1920",
  }),
  "ai-drama": Object.freeze({
    labelKo: "AI 드라마",
    shortKo: "AI 드라마",
    hintKo: "2.39:1 시네마 비율로 대사·성우 연기·자막 타이밍과 카메라 무브를 정리해요.",
    aspectLabel: "2.39:1 · 드라마",
    aspectRatioCode: "2.39:1",
    resolutionLabel: "2560×1080",
  }),
});

export const PLOTR_EFFECT_LINE_LABELS: Readonly<Record<PlotrEffectLineKind, string>> =
  Object.freeze({
    none: "효과선 없음",
    focus: "집중선",
    speed: "속도선",
    fall: "낙하선",
    flash: "플래시",
  });

export const PLOTR_SFX_PRESETS: readonly string[] = Object.freeze([
  "쾅!",
  "콰앙!",
  "드드득",
  "스윽",
  "두근…",
  "번쩍!",
  "챙—!",
  "휘이잉",
]);

export const PLOTR_ASSET_CATEGORY_LABELS: Readonly<Record<PlotrAssetCategory, string>> =
  Object.freeze({
    character: "인물",
    location: "배경",
    prop: "소품",
  });
