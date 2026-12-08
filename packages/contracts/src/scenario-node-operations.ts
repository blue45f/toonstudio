import {
  evaluatePromptConsistencyWithFeedback,
  synthesizeBeatNovelProse,
} from "./scenario-node-pipeline";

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
): string {
  const allCuts = graph.scenes.flatMap((sc) =>
    sc.cuts.map((cut) => ({ scene: sc, cut })),
  );
  const selected = cutId !== undefined ? allCuts.filter((item) => item.cut.id === cutId) : allCuts;
  if (cutId !== undefined && selected.length !== 1) throw new Error("내보낼 콘티 컷을 찾을 수 없어요.");
  const targetList = selected;
  if (targetList.length === 0) throw new Error("내보낼 콘티 컷이 없어요.");
  if (targetList.some(({ cut }) => cut.comfyWorkflowTarget !== "comfyui-sdxl-controlnet")) throw new Error("관리형 T2I 계획은 ComfyUI 워크플로로 제출할 수 없어요.");
  const nodes: Record<string, unknown> = {
    "1": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: "toonstudio_webtoon_xl_base.safetensors" },
    },
  };
  targetList.forEach(({ scene, cut }, idx) => {
    const baseId = idx * 10 + 10;
    const primaryChar = graph.characters.find((c) => scene.characterIds.includes(c.id)) ?? graph.characters[0];
    const seed = primaryChar?.consistencySeed ?? 424242;
    nodes[String(baseId)] = {
      class_type: "CLIPTextEncode",
      inputs: { text: cut.t2iPrompt, clip: ["1", 1] },
    };
    nodes[String(baseId + 1)] = {
      class_type: "CLIPTextEncode",
      inputs: { text: "흐릿한 선화, 캐릭터 얼굴 변형, 일관성 깨짐, 워터마크", clip: ["1", 1] },
    };
    nodes[String(baseId + 2)] = {
      class_type: "EmptyLatentImage",
      inputs: { width: 1024, height: 1024, batch_size: 1 },
    };
    nodes[String(baseId + 3)] = {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 28,
        cfg: 7.0,
        sampler_name: "euler_ancestral",
        scheduler: "normal",
        denoise: 1.0,
        model: ["1", 0],
        positive: [String(baseId), 0],
        negative: [String(baseId + 1), 0],
        latent_image: [String(baseId + 2), 0],
      },
    };
    nodes[String(baseId + 4)] = {
      class_type: "VAEDecode",
      inputs: { samples: [String(baseId + 3), 0], vae: ["1", 2] },
    };
    nodes[String(baseId + 5)] = {
      class_type: "SaveImage",
      inputs: { filename_prefix: `${graph.projectId}_${cut.id}`, images: [String(baseId + 4), 0] },
    };
  });
  return JSON.stringify({ projectId: graph.projectId, workflow: nodes }, null, 2);
}
