import { z } from "zod";

/**
 * 서사 그래프 파이프라인 공용 타입·스키마·문체(`.ton`) 프로필 정본.
 */

export const SCENARIO_GENRE_PRESETS = [
  "romance-fantasy",
  "modern-thriller",
  "academy-action",
  "historical-martial",
  "sf-mystery",
] as const;
export type ScenarioGenrePreset = (typeof SCENARIO_GENRE_PRESETS)[number];

export const SCENE_TIME_OF_DAY = ["day", "sunset", "night", "dawn", "indoor"] as const;
export type SceneTimeOfDay = (typeof SCENE_TIME_OF_DAY)[number];

export const SCENE_MOOD_TONES = [
  "calm",
  "uneasy-dark",
  "tense-battle",
  "warm-romantic",
  "melancholic",
  "mysterious",
] as const;
export type SceneMoodTone = (typeof SCENE_MOOD_TONES)[number];

export const CAMERA_FRAMING_RULES = [
  "character-and-bg-balanced",
  "extreme-closeup",
  "two-shot-dialogue",
  "wide-landscape-establishing",
  "low-angle-dynamic",
  "over-the-shoulder",
] as const;
export type CameraFramingRule = (typeof CAMERA_FRAMING_RULES)[number];

const safeId = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/u);

export const toneStyleProfileSchema = z
  .object({
    id: safeId,
    fileName: z
      .string()
      .min(3)
      .max(120)
      .refine((s) => s.toLowerCase().endsWith(".ton"), {
        message: "문체 프로필 파일 확장자는 .ton 이어야 해요.",
      }),
    labelKo: z.string().min(1).max(80),
    sentenceCadence: z.enum(["concise-hardboiled", "lyrical-descriptive", "webnovel-fast-dialogue"]),
    endingRegister: z.enum(["plain-narrative", "polite-warm", "classical-epic"]),
    sensoryDensity: z.number().min(0).max(1),
    signatureDirectivesKo: z.string().min(1).max(600),
  })
  .strict();
export type ToneStyleProfile = z.infer<typeof toneStyleProfileSchema>;

export const DEFAULT_TONE_STYLE_PROFILES: readonly ToneStyleProfile[] = Object.freeze([
  {
    id: "ton-webnovel-fast",
    fileName: "webnovel-paced.ton",
    labelKo: "속도감 있는 웹소설체 (webnovel-paced.ton)",
    sentenceCadence: "webnovel-fast-dialogue",
    endingRegister: "plain-narrative",
    sensoryDensity: 0.55,
    signatureDirectivesKo: "짧은 호흡의 행동 묘사와 대사 위주로 장면 전환을 빠르게 밀어붙인다.",
  },
  {
    id: "ton-noir-thriller",
    fileName: "dark-cinema.ton",
    labelKo: "묵직한 영화 시나리오·누아르체 (dark-cinema.ton)",
    sentenceCadence: "concise-hardboiled",
    endingRegister: "plain-narrative",
    sensoryDensity: 0.78,
    signatureDirectivesKo: "빛과 그림자, 공간의 공기감을 건조하고 긴장감 있는 단문으로 포착한다.",
  },
  {
    id: "ton-romance-lyrical",
    fileName: "lyrical-emotion.ton",
    labelKo: "섬세한 감정선 서정체 (lyrical-emotion.ton)",
    sentenceCadence: "lyrical-descriptive",
    endingRegister: "polite-warm",
    sensoryDensity: 0.85,
    signatureDirectivesKo: "인물의 미세한 시선 흔들림과 계절·조명의 온도감을 풍부하게 묘사한다.",
  },
]);

export interface ScenarioCharacterNode {
  readonly id: string;
  readonly name: string;
  readonly visualAnchorPrompt: string;
  readonly personalityNote: string;
  readonly consistencySeed: number;
}

export interface ScenarioLocationNode {
  readonly id: string;
  readonly name: string;
  readonly architecturePrompt: string;
}

export interface ScenarioDialogueTurn {
  readonly speaker: string;
  readonly line: string;
}

export interface ScenarioBeatNode {
  readonly id: string;
  readonly sceneId: string;
  readonly order: number;
  readonly summary: string;
  readonly generatedProse: string;
  readonly toneProfileId: string;
}

export interface ScenarioContiCutNode {
  readonly id: string;
  readonly sceneId: string;
  readonly order: number;
  readonly cameraRule: CameraFramingRule;
  readonly directingRuleKo: string;
  readonly t2iPrompt: string;
  readonly comfyWorkflowTarget: "comfyui-sdxl-controlnet" | "managed-t2i-backbone";
  readonly consistencyScore: number;
  readonly refinementLoopsRun: number;
}

export interface ShotRetakeVersion {
  readonly versionIndex: number;
  readonly seed: number;
  readonly videoPrompt: string;
  readonly cameraMotion: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "shake" | "static";
  readonly durationSec: number;
  readonly adopted: boolean;
}

export interface ScenarioDirectorShotNode {
  readonly id: string;
  readonly sceneId: string;
  readonly cutId: string;
  readonly order: number;
  readonly generationMode: "T2V" | "I2V";
  readonly activeRetakeIndex: number;
  readonly retakes: readonly ShotRetakeVersion[];
}

export interface ScenarioSceneNode {
  readonly id: string;
  readonly sceneNumber: number;
  readonly title: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly timeOfDay: SceneTimeOfDay;
  readonly mood: SceneMoodTone;
  readonly characterIds: readonly string[];
  readonly actionLines: readonly string[];
  readonly dialogues: readonly ScenarioDialogueTurn[];
  readonly beats: readonly ScenarioBeatNode[];
  readonly cuts: readonly ScenarioContiCutNode[];
  readonly shots: readonly ScenarioDirectorShotNode[];
}

export interface ScenarioGraphEdge {
  readonly fromId: string;
  readonly toId: string;
  readonly relation: "located-in" | "features-character" | "expands-to-beat" | "renders-cut" | "directs-shot";
}

export interface CreatorIpOwnershipCertificate {
  readonly ipOwnerRole: "unknown";
  readonly scenarioDerived: true;
  readonly imageOwnership: "unknown";
  readonly videoOwnership: "unknown";
  readonly statementKo: string;
}

export interface ScenarioNodeGraphDocument {
  readonly sourceText: string;
  readonly projectId: string;
  readonly title: string;
  readonly genre: ScenarioGenrePreset;
  readonly synopsis: string;
  readonly worldSetting: string;
  readonly characters: readonly ScenarioCharacterNode[];
  readonly locations: readonly ScenarioLocationNode[];
  readonly scenes: readonly ScenarioSceneNode[];
  readonly edges: readonly ScenarioGraphEdge[];
  readonly ipCertificate: CreatorIpOwnershipCertificate;
}

export const TIME_LABELS_KO: Readonly<Record<SceneTimeOfDay, string>> = Object.freeze({
  day: "낮 자연광",
  sunset: "노을 역광",
  night: "깊은 밤 야간 조명",
  dawn: "새벽 푸른 여명",
  indoor: "실내 간접광",
});

export const MOOD_LABELS_KO: Readonly<Record<SceneMoodTone, string>> = Object.freeze({
  calm: "차분한 일상 톤",
  "uneasy-dark": "어둡고 불안한 서스펜스 톤",
  "tense-battle": "역동적인 고긴장 액션 톤",
  "warm-romantic": "따스하고 부드러운 감성 톤",
  melancholic: "차분하고 애틋한 서정 톤",
  mysterious: "안개 낀 미스터리 톤",
});

export const CAMERA_LABELS_KO: Readonly<Record<CameraFramingRule, string>> = Object.freeze({
  "character-and-bg-balanced": "인물·배경 균형 미디엄 샷",
  "extreme-closeup": "감정 강조 클로즈업 샷",
  "two-shot-dialogue": "시선 교차 대화형 투샷",
  "wide-landscape-establishing": "공간 설정 와이드 풍경 샷",
  "low-angle-dynamic": "역동적 로우앵글 샷",
  "over-the-shoulder": "어깨 너머 시점(OTS) 샷",
});
