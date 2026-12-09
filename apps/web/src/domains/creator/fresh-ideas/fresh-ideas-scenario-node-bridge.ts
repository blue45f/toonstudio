/**
 * `@generate-fresh-ideas` Mode A(3·4컷 스토리보드 시드 패킷 / 40:60 하이브리드) &
 * Mode C(3·4·5부작 연재 아크 바이블) ⇄ 5단계 시나리오 노드 그래프·ComfyUI 워크벤치 양방향 폐루프 브리지.
 */

import {
  COMFY_WORKFLOW_TEMPLATE_IDS,
  DEFAULT_TONE_STYLE_PROFILES,
  evaluatePromptConsistencyWithFeedback,
  resolveScenarioToneProfile,
  scenarioNodeGraphDocumentSchema,
  synthesizeBeatNovelProse,
  type CameraFramingRule,
  type ComfyWorkflowTemplateId,
  type ScenarioCharacterNode,
  type ScenarioDialogueTurn,
  type ScenarioGenrePreset,
  type ScenarioGraphEdge,
  type ScenarioLocationNode,
  type ScenarioNodeGraphDocument,
  type ScenarioSceneNode,
  type SceneMoodTone,
  type SceneTimeOfDay,
  type ShotRetakeVersion,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";

import {
  isBalloonSafeZoneMaskLayout,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import { convertScenarioGraphToMotionEpisode } from "../motion-webtoon/scenario-node-to-motion-bridge";
import { buildMotionToFreshIdeasHandoff } from "./fresh-ideas-channel-motion-bridge";
import { auditStoryboardCliffhangerPull } from "./fresh-ideas-cliffhanger-pull-audit";
import {
  clearPendingScenarioGraphSeed,
  consumePendingScenarioGraphSeed,
  peekPendingScenarioGraphSeed,
  sanitizeScenarioSafeIdToken,
  STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT,
  STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY,
  subscribePendingScenarioGraphSeed,
  writePendingScenarioGraphSeed,
  type BuildScenarioGraphSeedOptions,
  type BuiltScenarioGraphFromFreshIdeas,
  type PendingScenarioGraphSeedPayload,
  type RecommendedCutComfyRouting,
  type ScenarioGraphSeedOriginKind,
} from "./fresh-ideas-scenario-node-queue";
import {
  sharpenStoryboardPacingAndCliffhanger,
  type SerializedArcBiblePack,
} from "./fresh-ideas-series-arc-and-sharpen";
import {
  publishMotionHandoffToFreshIdeas,
  type MotionToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCameraShotCode,
  StoryboardSeedCutV3,
} from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardVoiceRehearsal } from "./fresh-ideas-voice-rehearsal-meter";

export {
  STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT,
  STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY,
  clearPendingScenarioGraphSeed,
  consumePendingScenarioGraphSeed,
  peekPendingScenarioGraphSeed,
  subscribePendingScenarioGraphSeed,
  type BuildScenarioGraphSeedOptions,
  type BuiltScenarioGraphFromFreshIdeas,
  type PendingScenarioGraphSeedPayload,
  type RecommendedCutComfyRouting,
  type ScenarioGraphSeedOriginKind,
};

function deterministicSeed32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % 899_999) + 100_000;
}

function clampTitle(raw: string, fallback: string): string {
  const compact = raw.replace(/\s+/gu, " ").trim();
  if (!compact) return fallback;
  return compact.length <= 120 ? compact : `${compact.slice(0, 117).trimEnd()}...`;
}

export function mapShotCodeToCameraFramingRule(
  shotCode: StoryboardCameraShotCode,
): CameraFramingRule {
  switch (shotCode) {
    case "ECU":
    case "CU":
      return "extreme-closeup";
    case "LOW":
      return "low-angle-dynamic";
    case "OTS":
      return "over-the-shoulder";
    case "MCU":
      return "two-shot-dialogue";
    case "EWS":
    case "WS":
    case "HIGH":
      return "wide-landscape-establishing";
    case "MS":
      return "character-and-bg-balanced";
  }
}

export function mapShotCodeToDirectorCameraMotion(
  shotCode: StoryboardCameraShotCode,
): ShotRetakeVersion["cameraMotion"] {
  switch (shotCode) {
    case "ECU":
    case "CU":
      return "zoom-in";
    case "EWS":
    case "WS":
      return "zoom-out";
    case "LOW":
      return "shake";
    case "OTS":
    case "MS":
      return "pan-right";
    case "MCU":
    case "HIGH":
      return "pan-left";
  }
}

/**
 * 컷별 카메라 샷 코드·화자 유무·대사 글자 수·엔딩 여부에 맞춰
 * 최적 ComfyUI 워크플로 템플릿과 말풍선 안전영역 배치를 결정론적으로 배정한다.
 */
export function recommendComfyTemplateAndSafeZoneForCut(params: {
  readonly shotCode: StoryboardCameraShotCode;
  readonly dialogueCharacterCount: number;
  readonly hasCharacterSpeaker: boolean;
  readonly sceneNumber: number;
  readonly isEpisodeEndingCut?: boolean;
}): {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly rationaleKo: string;
} {
  const {
    shotCode,
    dialogueCharacterCount,
    hasCharacterSpeaker,
    sceneNumber,
    isEpisodeEndingCut = false,
  } = params;

  let balloonSafeZoneLayout: BalloonSafeZoneMaskLayout = "none";
  if (dialogueCharacterCount > 0) {
    if (
      dialogueCharacterCount >= 26 ||
      (isEpisodeEndingCut && dialogueCharacterCount >= 16)
    ) {
      balloonSafeZoneLayout = "dual-diagonal";
    } else if (sceneNumber % 2 === 1) {
      balloonSafeZoneLayout = "top-right-lead";
    } else {
      balloonSafeZoneLayout = "top-left-lead";
    }
  }

  if (shotCode === "ECU" || shotCode === "CU") {
    if (!hasCharacterSpeaker) {
      return {
        templateId: "controlnet-lineart",
        balloonSafeZoneLayout,
        rationaleKo: `${shotCode} 소품·단서 클로즈업이라 선화 구조 가이드(controlnet-lineart)를 우선 고정해요.`,
      };
    }
    if (dialogueCharacterCount <= 12 && balloonSafeZoneLayout === "none") {
      return {
        templateId: "ipadapter-faceid",
        balloonSafeZoneLayout,
        rationaleKo: `${shotCode} 인물 표정 단독 포커스 컷이라 얼굴 일관성(ipadapter-faceid)을 우선 적용해요.`,
      };
    }
    return {
      templateId: "controlnet-ipadapter-hybrid",
      balloonSafeZoneLayout,
      rationaleKo: `${shotCode} 인물 표정 시트와 말풍선 여백(${balloonSafeZoneLayout})을 동시에 잠그는 하이브리드 워크플로예요.`,
    };
  }

  if (shotCode === "EWS" || shotCode === "WS" || shotCode === "HIGH") {
    return {
      templateId: "controlnet-lineart",
      balloonSafeZoneLayout,
      rationaleKo: `${shotCode} 공간·투시 설정 컷이라 배경 구조 선화(controlnet-lineart) 정합을 최우선으로 배정해요.`,
    };
  }

  return {
    templateId: "controlnet-ipadapter-hybrid",
    balloonSafeZoneLayout,
    rationaleKo: `${shotCode} 인물 실루엣과 배경 구도를 함께 유지하는 하이브리드 워크플로예요.`,
  };
}

/** `directingRuleKo`에 박제된 `[Comfy:<templateId> · 여백:<layout>]` 태그를 복원한다. */
export function parseRecommendedCutRoutingFromDirectingRule(
  directingRuleKo: string | undefined,
): {
  readonly templateId?: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
} {
  if (!directingRuleKo) return {};
  const match = /\[Comfy:([a-z0-9-]+)\s*·\s*여백:([a-z0-9-]+)\]/iu.exec(
    directingRuleKo,
  );
  if (!match) return {};
  const rawTemplate = match[1]?.toLowerCase();
  const rawLayout = match[2]?.toLowerCase();
  const templateId = (
    COMFY_WORKFLOW_TEMPLATE_IDS as readonly string[]
  ).includes(rawTemplate ?? "")
    ? (rawTemplate as ComfyWorkflowTemplateId)
    : undefined;
  const balloonSafeZoneLayout = isBalloonSafeZoneMaskLayout(rawLayout)
    ? rawLayout
    : undefined;
  return {
    ...(templateId ? { templateId } : {}),
    ...(balloonSafeZoneLayout ? { balloonSafeZoneLayout } : {}),
  };
}

export function inferSceneTimeFromLightingHint(lightingHintKo: string): SceneTimeOfDay {
  const kelvinMatch = /(\d{4})\s*K/iu.exec(lightingHintKo);
  const kelvin = kelvinMatch ? Number.parseInt(kelvinMatch[1] ?? "0", 10) : null;
  if (/노을|석양|웜\s*키라이트/iu.test(lightingHintKo) || (kelvin !== null && kelvin <= 3800)) {
    return "sunset";
  }
  if (/심야|암부|청회색\s*역광|야간/iu.test(lightingHintKo) || (kelvin !== null && kelvin >= 6100)) {
    return "night";
  }
  if (/새벽|여명/iu.test(lightingHintKo)) {
    return "dawn";
  }
  if (/창가|작업등|스튜디오|실내|보조등/iu.test(lightingHintKo)) {
    return "indoor";
  }
  return "day";
}

function resolveGenreMoodAndToneForLens(lensId: string): {
  readonly genre: ScenarioGenrePreset;
  readonly mood: SceneMoodTone;
  readonly toneProfile: ToneStyleProfile;
} {
  if (lensId === "personal-story-hook") {
    return {
      genre: "romance-fantasy",
      mood: "warm-romantic",
      toneProfile: resolveScenarioToneProfile({ toneProfileId: "ton-romance-lyrical" }),
    };
  }
  if (lensId === "practical-playbook") {
    return {
      genre: "academy-action",
      mood: "tense-battle",
      toneProfile: resolveScenarioToneProfile({ toneProfileId: "ton-webnovel-fast" }),
    };
  }
  if (lensId === "what-they-missed" || lensId === "data-evidence-angle") {
    return {
      genre: "sf-mystery",
      mood: "mysterious",
      toneProfile: resolveScenarioToneProfile({ toneProfileId: "ton-noir-thriller" }),
    };
  }
  return {
    genre: "modern-thriller",
    mood: "uneasy-dark",
    toneProfile:
      DEFAULT_TONE_STYLE_PROFILES.find((item) => item.id === "ton-noir-thriller") ??
      DEFAULT_TONE_STYLE_PROFILES[0]!,
  };
}

interface CutSceneCompilationSpec {
  readonly sceneNumber: number;
  readonly episodeLabelKo: string;
  readonly cut: StoryboardSeedCutV3;
  readonly location: ScenarioLocationNode;
  readonly mood: SceneMoodTone;
  readonly toneProfile: ToneStyleProfile;
  readonly voiceDurationSec: number;
  readonly isEpisodeEndingCut: boolean;
  readonly cliffhangerPullScore: number;
  readonly continuityNoteKo?: string;
}

function compileCutSpecsToScenarioGraph(params: {
  readonly projectId: string;
  readonly title: string;
  readonly genre: ScenarioGenrePreset;
  readonly synopsis: string;
  readonly worldSetting: string;
  readonly sourceText: string;
  readonly specs: readonly CutSceneCompilationSpec[];
}): {
  readonly graph: ScenarioNodeGraphDocument;
  readonly cutWorkflowRouting: Readonly<Record<string, RecommendedCutComfyRouting>>;
} {
  const characterMap = new Map<string, ScenarioCharacterNode>();
  const locationMap = new Map<string, ScenarioLocationNode>();
  const routingMap: Record<string, RecommendedCutComfyRouting> = {};

  const ensureCharacter = (rawSpeaker: string | null): ScenarioCharacterNode => {
    const cleanName = (rawSpeaker?.trim() || "주인공").slice(0, 120);
    const existing = characterMap.get(cleanName);
    if (existing) return existing;
    const created: ScenarioCharacterNode = {
      id: `char-${characterMap.size + 1}`,
      name: cleanName,
      visualAnchorPrompt: `${cleanName} 웹툰 주연 고정 캐릭터 시트 · 선화 두께·헤어 실루엣·의상 디테일 일관성 유지`,
      personalityNote: "Fresh Ideas 스토리보드 시드 패킷 기반 화자",
      consistencySeed: deterministicSeed32(`${params.projectId}:${cleanName}`),
    };
    characterMap.set(cleanName, created);
    return created;
  };

  for (const spec of params.specs) {
    locationMap.set(spec.location.id, spec.location);
    ensureCharacter(spec.cut.speakerKo);
  }
  if (characterMap.size === 0) {
    ensureCharacter("주인공");
  }

  const scenes: ScenarioSceneNode[] = [];
  const prevPrompts: string[] = [];

  for (let idx = 0; idx < params.specs.length; idx += 1) {
    const spec = params.specs[idx]!;
    const sceneId = `scene-${spec.sceneNumber}`;
    const cutId = `${sceneId}-cut-1`;
    const shotId = `${sceneId}-shot-1`;
    const speakerNode = ensureCharacter(spec.cut.speakerKo);
    const timeOfDay = inferSceneTimeFromLightingHint(spec.cut.lightingHintKo);
    const cameraRule = mapShotCodeToCameraFramingRule(spec.cut.cameraShotCode);
    const cameraMotion = mapShotCodeToDirectorCameraMotion(spec.cut.cameraShotCode);

    const dialogueLine = spec.cut.dialogueDraftKo.trim();
    const dialogues: ScenarioDialogueTurn[] = dialogueLine
      ? [{ speaker: speakerNode.name, line: dialogueLine }]
      : [];

    const recommendedRouting = recommendComfyTemplateAndSafeZoneForCut({
      shotCode: spec.cut.cameraShotCode,
      dialogueCharacterCount: spec.cut.dialogueCharacterCount,
      hasCharacterSpeaker:
        spec.cut.speakerKo !== null && spec.cut.dialogueKind !== "narration",
      sceneNumber: spec.sceneNumber,
      isEpisodeEndingCut: spec.isEpisodeEndingCut,
    });
    routingMap[cutId] = Object.freeze({
      cutId,
      sceneNumber: spec.sceneNumber,
      shotCode: spec.cut.cameraShotCode,
      templateId: recommendedRouting.templateId,
      balloonSafeZoneLayout: recommendedRouting.balloonSafeZoneLayout,
      rationaleKo: recommendedRouting.rationaleKo,
    });

    const actionLines = [
      `[${spec.cut.cameraShotCode}] ${spec.cut.actionDirectionKo}`,
      `구도: ${spec.cut.compositionKo}`,
      `조명: ${spec.cut.lightingHintKo}`,
      `3D·선화 가이드: ${spec.cut.bg3dGuidanceKo}`,
      ...(spec.continuityNoteKo ? [`연결 연출: ${spec.continuityNoteKo}`] : []),
    ];

    const actionSummary = `${spec.cut.actionDirectionKo} (${spec.cut.compositionKo})`;
    const beatId = `${sceneId}-beat-1`;
    const generatedProse = synthesizeBeatNovelProse({
      locationName: spec.location.name,
      timeOfDay,
      mood: spec.mood,
      actionSummary,
      dialogues,
      toneProfile: spec.toneProfile,
    });

    const directingParts = [
      `[Comfy:${recommendedRouting.templateId} · 여백:${recommendedRouting.balloonSafeZoneLayout}]`,
      `샷 ${spec.cut.cameraShotCode}`,
      spec.cut.lightingHintKo,
      spec.cut.bg3dGuidanceKo,
      ...(spec.isEpisodeEndingCut
        ? [`엔딩 클리프행어 견인 ${spec.cliffhangerPullScore}/100`]
        : []),
    ];
    const directingRuleKo = directingParts.join(" · ").slice(0, 1_900);

    const optimized = evaluatePromptConsistencyWithFeedback({
      rawActionText: `${actionSummary} | 조명: ${spec.cut.lightingHintKo} | ${spec.cut.bg3dGuidanceKo}`,
      characterAnchors: [`${speakerNode.name}[seed:${speakerNode.consistencySeed}]`],
      locationPrompt: spec.location.architecturePrompt,
      mood: spec.mood,
      timeOfDay,
      cameraRule,
      previousScenePrompts: prevPrompts,
    });
    prevPrompts.push(optimized.optimizedPrompt);

    const durationSec = Number(
      Math.max(3, Math.min(12, Math.max(spec.voiceDurationSec + 1.2, 3.6))).toFixed(1),
    );
    const prevBeat = idx > 0 ? params.specs[idx - 1]!.cut.beatRoleKo : "오프닝 도입";
    const nextBeat =
      idx + 1 < params.specs.length
        ? params.specs[idx + 1]!.cut.beatRoleKo
        : `클리프행어 정지점(${spec.cliffhangerPullScore}점)`;

    scenes.push({
      id: sceneId,
      sceneNumber: spec.sceneNumber,
      title: `${spec.episodeLabelKo} · 컷 ${spec.cut.cutNumber} ${spec.cut.beatRoleKo} (${spec.cut.cameraShotCode})`.slice(
        0,
        500,
      ),
      locationId: spec.location.id,
      locationName: spec.location.name,
      timeOfDay,
      mood: spec.mood,
      characterIds: [speakerNode.id],
      actionLines,
      dialogues,
      beats: [
        {
          id: beatId,
          sceneId,
          order: 1,
          summary: actionSummary,
          generatedProse,
          toneProfileId: spec.toneProfile.id,
        },
      ],
      cuts: [
        {
          id: cutId,
          sceneId,
          order: 1,
          cameraRule,
          directingRuleKo,
          t2iPrompt: optimized.optimizedPrompt,
          comfyWorkflowTarget: "comfyui-sdxl-controlnet",
          consistencyScore: optimized.consistencyScore,
          refinementLoopsRun: optimized.loopsRun,
        },
      ],
      shots: [
        {
          id: shotId,
          sceneId,
          cutId,
          order: 1,
          generationMode: "I2V",
          activeRetakeIndex: 0,
          retakes: [
            {
              versionIndex: 0,
              seed: deterministicSeed32(`${shotId}:${spec.cut.cameraShotCode}:${spec.cut.lightingHintKo}`),
              videoPrompt: `[WanVideo I2V · ${spec.cut.cameraShotCode} · ${cameraMotion}] ${spec.location.name} (${spec.cut.lightingHintKo}) | ${prevBeat} → ${actionSummary} → ${nextBeat}`,
              cameraMotion,
              durationSec,
              adopted: true,
            },
          ],
        },
      ],
    });
  }

  const edges: ScenarioGraphEdge[] = [];
  for (const scene of scenes) {
    edges.push({ fromId: scene.locationId, toId: scene.id, relation: "located-in" });
    for (const cid of scene.characterIds) {
      edges.push({ fromId: cid, toId: scene.id, relation: "features-character" });
    }
    for (const beat of scene.beats) {
      edges.push({ fromId: scene.id, toId: beat.id, relation: "expands-to-beat" });
    }
    for (const cut of scene.cuts) {
      edges.push({ fromId: scene.id, toId: cut.id, relation: "renders-cut" });
    }
    for (const shot of scene.shots) {
      edges.push({ fromId: shot.cutId, toId: shot.id, relation: "directs-shot" });
    }
  }

  const graph = scenarioNodeGraphDocumentSchema.parse({
    sourceText: params.sourceText.slice(0, 240_000),
    projectId: params.projectId,
    title: clampTitle(params.title, "Fresh Ideas 시나리오 콘티"),
    genre: params.genre,
    synopsis: params.synopsis.slice(0, 19_000),
    worldSetting: params.worldSetting.slice(0, 19_000),
    characters: [...characterMap.values()],
    locations: [...locationMap.values()],
    scenes,
    edges,
    ipCertificate: {
      ipOwnerRole: "unknown",
      scenarioDerived: true,
      imageOwnership: "unknown",
      videoOwnership: "unknown",
      statementKo:
        "입력 원고와 참조 자료의 권리, 실제 사용한 생성 제공자의 약관을 확인해 주세요. 이 초안만으로 이미지·영상의 소유권이나 상업 이용 권한을 보증하지 않아요.",
    },
  });

  return {
    graph,
    cutWorkflowRouting: Object.freeze(routingMap),
  };
}

/**
 * Mode A 3컷·4컷 스토리보드 시드 패킷(단일 렌즈 및 40/60 하이브리드 접합 포함)을
 * 5단계 `ScenarioNodeGraphDocument`로 결정론 컴파일한다.
 */
export function buildScenarioGraphFromStoryboardPacket(
  packet: FreshIdeasThreeCutStoryboardPacket,
  options: BuildScenarioGraphSeedOptions = {},
): BuiltScenarioGraphFromFreshIdeas {
  const autoSharpen = options.autoSharpenCliffhanger === true;
  const sharpenOutcome = autoSharpen ? sharpenStoryboardPacingAndCliffhanger(packet) : null;
  const effectivePacket = sharpenOutcome ? sharpenOutcome.packet : packet;
  const sharpenedCount =
    sharpenOutcome && sharpenOutcome.changedCutNumbers.length > 0 ? 1 : 0;

  const voiceReport = evaluateStoryboardVoiceRehearsal(effectivePacket.cuts);
  const cliffhangerReport = auditStoryboardCliffhangerPull(effectivePacket);
  const style = resolveGenreMoodAndToneForLens(effectivePacket.lensId);

  const locationName = `${effectivePacket.sourceTitleKo} 주요 무대`.slice(0, 200);
  const primaryLocation: ScenarioLocationNode = {
    id: "loc-1",
    name: locationName,
    architecturePrompt: `${locationName} · ${effectivePacket.cuts[0]?.bg3dGuidanceKo ?? "일관된 투시선과 웹툰 배경 선화 밀도 유지"}`,
  };

  const specs: CutSceneCompilationSpec[] = effectivePacket.cuts.map((cut, index) => ({
    sceneNumber: index + 1,
    episodeLabelKo: "1화",
    cut,
    location: primaryLocation,
    mood: style.mood,
    toneProfile: style.toneProfile,
    voiceDurationSec: voiceReport.cuts[index]?.estimatedSeconds ?? 3.2,
    isEpisodeEndingCut: index === effectivePacket.cuts.length - 1,
    cliffhangerPullScore: cliffhangerReport.totalPullScore,
  }));

  const safePacketToken = sanitizeScenarioSafeIdToken(effectivePacket.packetId, "storyboard");
  const { graph, cutWorkflowRouting } = compileCutSpecsToScenarioGraph({
    projectId: `proj-fi-${safePacketToken}`,
    title: `${effectivePacket.sourceTitleKo} (${effectivePacket.lensIndexTag} · ${effectivePacket.v3LensAngleKo})`,
    genre: style.genre,
    synopsis: `[Fresh Ideas ${effectivePacket.lensIndexTag} · ${effectivePacket.v3LensAngleKo}] ${effectivePacket.cutCountOption}컷 스토리보드 시드 패킷(${effectivePacket.generationModeLabelKo}) 기반 서사 그래프. 엔딩 견인력 ${cliffhangerReport.totalPullScore}/100점(${cliffhangerReport.gradeLabelKo}).`,
    worldSetting: `원고 실측 기준: ${effectivePacket.telemetryBasisKo} · 3D/2D 가이드: ${effectivePacket.cuts[0]?.bg3dGuidanceKo ?? "공간 소실점 고정"}`,
    sourceText: effectivePacket.scriptText,
    specs,
  });

  const totalDurationSeconds = Number(
    graph.scenes
      .reduce((sum, sc) => sum + (sc.shots[0]?.retakes[0]?.durationSec ?? 4), 0)
      .toFixed(1),
  );

  return Object.freeze({
    originKind: "fresh-ideas-storyboard",
    sourcePacketId: effectivePacket.packetId,
    sourceTitleKo: effectivePacket.sourceTitleKo,
    lensSummaryKo: `${effectivePacket.lensIndexTag} · ${effectivePacket.v3LensAngleKo}`,
    recommendedToneId: style.toneProfile.id,
    sceneCount: graph.scenes.length,
    totalCutCount: graph.scenes.reduce((sum, sc) => sum + sc.cuts.length, 0),
    totalDurationSeconds,
    averagePullScore: cliffhangerReport.totalPullScore,
    sharpenedCount,
    cutWorkflowRouting,
    graph,
  });
}

/**
 * Mode C 3·4·5부작 `SerializedArcBiblePack` 전체 회차를 단일 캐스트·연속 씬 그래프인
 * `ScenarioNodeGraphDocument`로 일괄 컴파일한다.
 */
export function buildScenarioGraphFromSeasonArcPack(
  arcPack: SerializedArcBiblePack,
  options: BuildScenarioGraphSeedOptions = {},
): BuiltScenarioGraphFromFreshIdeas {
  const autoSharpen = options.autoSharpenCliffhanger !== false;
  const specs: CutSceneCompilationSpec[] = [];
  let runningSceneNumber = 1;
  let sharpenedCount = 0;
  let pullSum = 0;

  const firstEpisode = arcPack.episodes[0];
  const primaryStyle = resolveGenreMoodAndToneForLens(
    firstEpisode?.packet.lensId ?? "contrarian-take",
  );

  for (const entry of arcPack.episodes) {
    const sharpenOutcome = autoSharpen
      ? sharpenStoryboardPacingAndCliffhanger(entry.packet)
      : null;
    if (sharpenOutcome && sharpenOutcome.changedCutNumbers.length > 0) {
      sharpenedCount += 1;
    }
    const effectivePacket = sharpenOutcome ? sharpenOutcome.packet : entry.packet;
    const pullScore = sharpenOutcome
      ? sharpenOutcome.afterCliffhanger.totalPullScore
      : entry.cliffhangerPullScore;
    pullSum += pullScore;

    const epStyle = resolveGenreMoodAndToneForLens(effectivePacket.lensId);
    const voiceReport = evaluateStoryboardVoiceRehearsal(effectivePacket.cuts);
    const location: ScenarioLocationNode = {
      id: `loc-ep-${entry.partNumber}`,
      name: `${entry.partNumber}화 무대 · ${entry.episodeTitleKo}`.slice(0, 200),
      architecturePrompt: `${entry.episodeTitleKo} 중심 무대 · ${effectivePacket.cuts[0]?.bg3dGuidanceKo ?? "회차 간 통일된 공간 톤 유지"}`,
    };

    effectivePacket.cuts.forEach((cut, cutIdx) => {
      const isLastCut = cutIdx === effectivePacket.cuts.length - 1;
      specs.push({
        sceneNumber: runningSceneNumber,
        episodeLabelKo: `${entry.partNumber}화`,
        cut,
        location,
        mood: epStyle.mood,
        toneProfile: primaryStyle.toneProfile,
        voiceDurationSec: voiceReport.cuts[cutIdx]?.estimatedSeconds ?? 3.2,
        isEpisodeEndingCut: isLastCut,
        cliffhangerPullScore: pullScore,
        ...(isLastCut ? { continuityNoteKo: entry.continuityBridgeKo } : {}),
      });
      runningSceneNumber += 1;
    });
  }

  const averagePullScore =
    arcPack.episodes.length > 0 ? Math.round(pullSum / arcPack.episodes.length) : 0;
  const baseTitle = firstEpisode?.packet.sourceTitleKo.replace(/\s*\d+화$/u, "").trim() || "연재 아크";
  const arcToken = sanitizeScenarioSafeIdToken(
    `${arcPack.partCount}ep-${firstEpisode?.packet.packetId ?? "season"}`,
    "season-arc",
  );

  const { graph, cutWorkflowRouting } = compileCutSpecsToScenarioGraph({
    projectId: `proj-arc-${arcToken}`,
    title: `${baseTitle} (${arcPack.partCount}부작 시즌 아크 · 총 ${specs.length}컷)`,
    genre: primaryStyle.genre,
    synopsis: `${arcPack.partCount}부작 연재 아크 통합 시나리오 그래프 (${arcPack.summaryBadgeKo}). 회차 간 클리프행어-오프닝 직결 구조 적용.`,
    worldSetting: arcPack.episodes
      .map((ep) => `${ep.partNumber}화[${ep.lensIndexTag}]: ${ep.continuityBridgeKo}`)
      .join(" / "),
    sourceText: arcPack.combinedScriptTextKo,
    specs,
  });

  const totalDurationSeconds = Number(
    graph.scenes
      .reduce((sum, sc) => sum + (sc.shots[0]?.retakes[0]?.durationSec ?? 4), 0)
      .toFixed(1),
  );

  return Object.freeze({
    originKind: "fresh-ideas-season-arc",
    sourcePacketId: `arc-${arcPack.partCount}ep-${firstEpisode?.packet.packetId ?? "seed"}`,
    sourceTitleKo: baseTitle,
    lensSummaryKo: `${arcPack.partCount}부작 연재 아크 (${arcPack.episodes.map((e) => e.lensIndexTag).join("→")})`,
    recommendedToneId: primaryStyle.toneProfile.id,
    sceneCount: graph.scenes.length,
    totalCutCount: graph.scenes.reduce((sum, sc) => sum + sc.cuts.length, 0),
    totalDurationSeconds,
    averagePullScore,
    sharpenedCount,
    cutWorkflowRouting,
    graph,
  });
}

export function stagePendingScenarioGraphFromStoryboard(
  packet: FreshIdeasThreeCutStoryboardPacket,
  options: BuildScenarioGraphSeedOptions = {},
): PendingScenarioGraphSeedPayload {
  const built = buildScenarioGraphFromStoryboardPacket(packet, options);
  return writePendingScenarioGraphSeed(built, options);
}

export function stagePendingScenarioGraphFromSeasonArc(
  arcPack: SerializedArcBiblePack,
  options: BuildScenarioGraphSeedOptions = {},
): PendingScenarioGraphSeedPayload {
  const built = buildScenarioGraphFromSeasonArcPack(arcPack, options);
  return writePendingScenarioGraphSeed(built, options);
}

export function buildScenarioToFreshIdeasHandoff(
  graph: ScenarioNodeGraphDocument,
  renderedImages: Readonly<Record<string, string>> = {},
  nowIso = new Date().toISOString(),
): MotionToFreshIdeasHandoffPacket {
  const episode = convertScenarioGraphToMotionEpisode(graph, renderedImages);
  const base = buildMotionToFreshIdeasHandoff(episode, nowIso);
  const locationNames = graph.locations.map((loc) => loc.name).join(", ");
  const castNames = graph.characters.map((ch) => ch.name).join(", ");

  return Object.freeze({
    ...base,
    handoffId: `scenario-handoff-${sanitizeScenarioSafeIdToken(graph.projectId, "proj")}-${graph.scenes.length}s`,
    prescriptionKo: `시나리오 노드 그래프 수신(${graph.scenes.length}개 씬 · ${episode.cuts.length}컷 · 인물 ${graph.characters.length}명): 5-Lens 리믹스 각도 도출 및 12채널 홍보·콘티 변주를 바로 실행할 수 있어요.`,
    prescriptionEn: `Scenario node graph (${graph.scenes.length} scenes · ${episode.cuts.length} cuts · ${graph.characters.length} cast): Ready for 5-Lens remix and 12-channel drafts.`,
    sourceTitleKo: `[시나리오 노드 리믹스] ${graph.title}`,
    sourceContentKo: [
      `시나리오 그래프 요약: 장르 ${graph.genre}, 총 ${graph.scenes.length}개 씬(${episode.cuts.length}컷), 등장인물(${castNames}), 배경 무대(${locationNames}).`,
      `시놉시스: ${graph.synopsis}`,
      base.sourceContentKo,
    ].join("\n"),
  });
}

export function stageScenarioGraphToFreshIdeas(
  graph: ScenarioNodeGraphDocument,
  renderedImages: Readonly<Record<string, string>> = {},
  nowIso = new Date().toISOString(),
): MotionToFreshIdeasHandoffPacket {
  const packet = buildScenarioToFreshIdeasHandoff(graph, renderedImages, nowIso);
  publishMotionHandoffToFreshIdeas(packet);
  return packet;
}
