import {
  buildComfyTemplateNodeGraph,
  type ComfyTemplateBuildOptions,
} from "./scenario-comfy-templates";
import {
  evaluatePromptConsistencyWithFeedback,
  synthesizeBeatNovelProse,
} from "./scenario-node-prose-helpers";

import type {
  CameraFramingRule,
  ScenarioCharacterNode,
  ScenarioGenrePreset,
  ScenarioLocationNode,
  ScenarioNodeGraphDocument,
  ToneStyleProfile,
} from "./scenario-node-types";

function deterministicHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const GENRE_WORLD_TEMPLATES_KO: Readonly<Record<ScenarioGenrePreset, string>> = Object.freeze({
  "romance-fantasy": "황실 아카데미와 고대 마탑이 공존하며 계절 조명의 색온도와 의상 문장이 신분을 드러내는 세계관",
  "modern-thriller": "비에 젖은 도심 고가도로와 지하 기록보관소를 중심으로 네온 반사광과 그림자 대비가 강조되는 현대 스릴러 무대",
  "academy-action": "이능력 훈련 돔과 도심 방호 구역이 맞닿아 고속 카메라 워크와 타격 이펙트 선화가 강조되는 학원 액션 세계관",
  "historical-martial": "안개 낀 협곡 객잔과 목조 누각을 배경으로 먹선 필압과 바람의 동선이 살아 있는 무협 사극 세계관",
  "sf-mystery": "궤도 정거장 격벽과 홀로그램 데이터 코어가 교차하며 차가운 청록 간접광이 흐르는 SF 미스터리 무대",
});

export function analyzeSynopsisIntoProjectBlueprint(input: {
  readonly synopsisText: string;
  readonly genre?: ScenarioGenrePreset;
}): {
  readonly genre: ScenarioGenrePreset;
  readonly treatmentKo: string;
  readonly worldSettingKo: string;
  readonly suggestedCharacters: readonly ScenarioCharacterNode[];
  readonly suggestedLocations: readonly ScenarioLocationNode[];
} {
  const genre = input.genre ?? "modern-thriller";
  const clean = input.synopsisText.trim() || "기억을 잃은 기록관이 마지막 열차에서 사라진 원고의 진실을 추적한다.";
  const nameCandidates = [...new Set((clean.match(/[가-힣]{2,4}(?=은|는|이|가|을|를|과|와)/gu) ?? []).slice(0, 3))];
  const names = nameCandidates.length > 0 ? nameCandidates : ["주은", "도윤"];
  const suggestedCharacters: ScenarioCharacterNode[] = names.map((name, idx) => ({
    id: `char-${idx + 1}`,
    name,
    visualAnchorPrompt: `${name} 고정 3면 캐릭터 시트 · 의상 실루엣·헤어 컬러·눈매 비례 고정`,
    personalityNote: idx === 0 ? "사건의 중심을 돌파하는 주동 인물" : "긴장감과 대립각을 만드는 핵심 파트너",
    consistencySeed: (deterministicHash(`${genre}:${name}`) % 899_999) + 100_000,
  }));

  const locMatches = [...new Set((clean.match(/[가-힣A-Za-z0-9]{2,10}(?:역|방|실|관|탑|거리|옥상|광장|연구소|카페|교실)/gu) ?? []).slice(0, 3))];
  const locs = locMatches.length > 0 ? locMatches : ["중앙역 승강장", "지하 기록보관실"];
  const suggestedLocations: ScenarioLocationNode[] = locs.map((loc, idx) => ({
    id: `loc-${idx + 1}`,
    name: loc,
    architecturePrompt: `${loc} 고정 소실점 배경 에셋 · 시간대 조명 전환 호환`,
  }));

  return {
    genre,
    treatmentKo: `[기] ${locs[0]}에서 ${names[0]}의 일상 균열 발생 → [승] 단서 추적과 인물 간 갈등 심화 → [전] ${locs[locs.length - 1]}에서 핵심 반전 대면 → [결] 다음 회차 클리프행어 연결 (${clean.slice(0, 120)})`,
    worldSettingKo: GENRE_WORLD_TEMPLATES_KO[genre],
    suggestedCharacters,
    suggestedLocations,
  };
}

export function batchGenerateAllWriterBeats(
  graph: ScenarioNodeGraphDocument,
  toneProfile: ToneStyleProfile,
): ScenarioNodeGraphDocument {
  return {
    ...graph,
    scenes: graph.scenes.map((scene) => ({
      ...scene,
      beats: scene.beats.map((beat) => ({
        ...beat,
        toneProfileId: toneProfile.id,
        generatedProse: synthesizeBeatNovelProse({
          locationName: scene.locationName,
          timeOfDay: scene.timeOfDay,
          mood: scene.mood,
          actionSummary: beat.summary,
          dialogues: scene.dialogues,
          toneProfile,
        }),
      })),
    })),
  };
}

export function batchGenerateAllContiCuts(
  graph: ScenarioNodeGraphDocument,
  options: {
    readonly cameraRule?: CameraFramingRule;
    readonly directingRuleKo?: string;
    readonly comfyWorkflowTarget?: "comfyui-sdxl-controlnet" | "managed-t2i-backbone";
  },
): ScenarioNodeGraphDocument {
  const prevPrompts: string[] = [];
  const nextScenes = graph.scenes.map((scene) => {
    const charAnchors = graph.characters
      .filter((c) => scene.characterIds.includes(c.id))
      .map((c) => `${c.name}[seed:${c.consistencySeed}]`);
    const nextCuts = scene.cuts.map((cut) => {
      const cam = options.cameraRule ?? cut.cameraRule;
      const dir = options.directingRuleKo?.trim() || cut.directingRuleKo;
      const opt = evaluatePromptConsistencyWithFeedback({
        rawActionText: `${scene.actionLines.join(" ")} (${dir})`,
        characterAnchors: charAnchors,
        locationPrompt: scene.locationName,
        mood: scene.mood,
        timeOfDay: scene.timeOfDay,
        cameraRule: cam,
        previousScenePrompts: prevPrompts,
      });
      prevPrompts.push(opt.optimizedPrompt);
      return {
        ...cut,
        cameraRule: cam,
        directingRuleKo: dir,
        comfyWorkflowTarget: options.comfyWorkflowTarget ?? cut.comfyWorkflowTarget,
        t2iPrompt: opt.optimizedPrompt,
        consistencyScore: opt.consistencyScore,
        refinementLoopsRun: opt.loopsRun,
      };
    });
    return { ...scene, cuts: nextCuts };
  });
  return { ...graph, scenes: nextScenes };
}

export function exportComfyUiContiWorkflowJson(
  graph: ScenarioNodeGraphDocument,
  cutId?: string,
  options: ComfyTemplateBuildOptions = {},
): string {
  const built = buildComfyTemplateNodeGraph(graph, cutId, options);
  return JSON.stringify(
    {
      projectId: graph.projectId,
      templateId: built.templateId,
      stage: built.stage,
      workflow: built.workflow,
    },
    null,
    2,
  );
}
