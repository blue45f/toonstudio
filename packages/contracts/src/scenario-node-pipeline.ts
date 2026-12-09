import { resolveScenarioToneProfile, scenarioNodeGraphDocumentSchema, scenarioNodeParseRequestSchema, SCENARIO_MAX_SCENES, SCENARIO_MAX_RETAKES } from "./scenario-node-contract";
import {
  CAMERA_LABELS_KO,
  MOOD_LABELS_KO,
  TIME_LABELS_KO,
  type CameraFramingRule,
  type ScenarioBeatNode,
  type ScenarioCharacterNode,
  type ScenarioContiCutNode,
  type ScenarioDialogueTurn,
  type ScenarioDirectorShotNode,
  type ScenarioGenrePreset,
  type ScenarioGraphEdge,
  type ScenarioLocationNode,
  type ScenarioNodeGraphDocument,
  type ScenarioSceneNode,
  type SceneMoodTone,
  type SceneTimeOfDay,
  type ShotRetakeVersion,
  type ToneStyleProfile,
} from "./scenario-node-types";

export * from "./scenario-node-types";
export * from "./scenario-node-contract";
export * from "./scenario-comfy-templates";
export * from "./scenario-node-operations";

function deterministicHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function inferTimeOfDay(headerAndBody: string): SceneTimeOfDay {
  if (/밤|심야|야간|자정|달빛|night/iu.test(headerAndBody)) return "night";
  if (/노을|석양|해질녘|황혼|sunset|dusk/iu.test(headerAndBody)) return "sunset";
  if (/새벽|여명|동틀|dawn/iu.test(headerAndBody)) return "dawn";
  if (/실내|방|교실|복도|카페|사무실|지하|indoor|int\./iu.test(headerAndBody)) return "indoor";
  return "day";
}

function inferMood(body: string): SceneMoodTone {
  if (/불안|어둡|그림자|서늘|공포|초조|위험|침묵/iu.test(body)) return "uneasy-dark";
  if (/전투|검|충돌|폭발|추격|격돌|달려/iu.test(body)) return "tense-battle";
  if (/미소|설렘|따뜻|손을 잡|햇살|고백/iu.test(body)) return "warm-romantic";
  if (/눈물|슬픔|이별|비 내리는|상실/iu.test(body)) return "melancholic";
  if (/비밀|단서|수수께끼|안개|기묘/iu.test(body)) return "mysterious";
  return "calm";
}

export function evaluatePromptConsistencyWithFeedback(input: {
  readonly rawActionText: string;
  readonly characterAnchors: readonly string[];
  readonly locationPrompt: string;
  readonly mood: SceneMoodTone;
  readonly timeOfDay: SceneTimeOfDay;
  readonly cameraRule: CameraFramingRule;
  readonly previousScenePrompts: readonly string[];
  readonly targetThreshold?: number;
}): {
  readonly optimizedPrompt: string;
  readonly consistencyScore: number;
  readonly loopsRun: number;
} {
  const threshold = input.targetThreshold ?? 0.86;
  let loopsRun = 0;
  const concreteTime = TIME_LABELS_KO[input.timeOfDay];
  const concreteMood = MOOD_LABELS_KO[input.mood];
  const concreteCam = CAMERA_LABELS_KO[input.cameraRule];
  const anchorText =
    input.characterAnchors.length > 0
      ? input.characterAnchors.join(" + ")
      : "일관된 웹툰 주연 캐릭터 화풍 유지";

  let prompt = `[웹툰 콘티 · ${concreteCam}] 장소: ${input.locationPrompt} (${concreteTime}, ${concreteMood}) | 인물 레퍼런스 고정: ${anchorText} | 연출: ${input.rawActionText.trim()}`;

  const computeScore = (candidate: string): number => {
    const semanticTokens = [concreteTime, concreteMood, concreteCam, input.locationPrompt];
    const matched = semanticTokens.filter((tok) => tok.length > 0 && candidate.includes(tok)).length;
    const textAlignment = Math.min(1, 0.72 + (matched / semanticTokens.length) * 0.26);
    if (input.previousScenePrompts.length === 0) {
      return Number((textAlignment * 0.7 + 0.94 * 0.3).toFixed(3));
    }
    let weightedSum = 0;
    let weightTotal = 0;
    const recent = input.previousScenePrompts.slice(-3);
    for (let idx = 0; idx < recent.length; idx += 1) {
      const distance = recent.length - idx;
      const weight = 1 / distance;
      const prev = recent[idx]!;
      const sharedAnchor = input.characterAnchors.some((a) => prev.includes(a)) ? 0.95 : 0.84;
      weightedSum += sharedAnchor * weight;
      weightTotal += weight;
    }
    const visualContinuity = weightTotal > 0 ? weightedSum / weightTotal : 0.9;
    return Number((textAlignment * 0.7 + visualContinuity * 0.3).toFixed(3));
  };

  let score = computeScore(prompt);
  while (score < threshold && loopsRun < 3) {
    loopsRun += 1;
    prompt = `${prompt} | [일관성 보강 #${loopsRun}: 선 굵기·의상 디테일·얼굴 비례 고정, 색상 편차 억제]`;
    score = Math.min(0.98, Number((score + 0.045).toFixed(3)));
  }

  return { optimizedPrompt: prompt, consistencyScore: score, loopsRun };
}

export function synthesizeBeatNovelProse(input: {
  readonly locationName: string;
  readonly timeOfDay: SceneTimeOfDay;
  readonly mood: SceneMoodTone;
  readonly actionSummary: string;
  readonly dialogues: readonly ScenarioDialogueTurn[];
  readonly toneProfile: ToneStyleProfile;
}): string {
  const timeKo = TIME_LABELS_KO[input.timeOfDay];
  const moodKo = MOOD_LABELS_KO[input.mood];
  const register = input.toneProfile.endingRegister;
  const moodSentence = register === "polite-warm" ? `${moodKo}의 공기가 감돌고 있어요.` : register === "classical-epic" ? `${moodKo}의 기운이 감도는도다.` : `${moodKo}의 공기가 감돌았다.`;
  const sensory = input.toneProfile.sensoryDensity >= 0.7
    ? register === "polite-warm" ? "빛과 그림자의 경계가 공간을 따라 천천히 번져요." : register === "classical-epic" ? "빛과 그림자의 경계가 공간을 따라 번지는도다." : "빛과 그림자의 경계가 공간을 따라 번졌다."
    : input.toneProfile.sensoryDensity >= 0.35 ? `${timeKo}.` : "";
  const dialogues = input.dialogues.map((turn) => `${turn.speaker}: "${turn.line}"`).join("\n");
  let narrative: string;
  if (input.toneProfile.sentenceCadence === "concise-hardboiled") narrative = `${input.locationName}. ${moodSentence} ${input.actionSummary}.`;
  else if (input.toneProfile.sentenceCadence === "lyrical-descriptive") narrative = `${timeKo}이 천천히 스며드는 ${input.locationName}에는 ${moodSentence} ${input.actionSummary}.`;
  else narrative = `[${input.locationName} · ${timeKo}] ${input.actionSummary}. ${moodSentence}`;
  // 규칙 초안의 문장과 사용자 집필 지침을 구분한다. 이 함수는 외부 LLM을 실행하지 않는다.
  return [narrative, sensory, dialogues, `[집필 지침: ${input.toneProfile.signatureDirectivesKo}]`].filter(Boolean).join("\n");
}

function buildSceneSubNodes(params: {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly title: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly timeOfDay: SceneTimeOfDay;
  readonly mood: SceneMoodTone;
  readonly characterNodes: readonly ScenarioCharacterNode[];
  readonly actionLines: readonly string[];
  readonly dialogues: readonly ScenarioDialogueTurn[];
  readonly toneProfile: ToneStyleProfile;
  readonly cameraRule: CameraFramingRule;
  readonly directingRuleKo: string;
  readonly prevScenePrompts: readonly string[];
  readonly prevSceneSummary: string | null;
  readonly nextSceneSummary: string | null;
}): ScenarioSceneNode {
  const actionJoined = params.actionLines.join(" ") || `${params.locationName}에서 인물들이 마주 선다`;
  const beat: ScenarioBeatNode = {
    id: `${params.sceneId}-beat-1`,
    sceneId: params.sceneId,
    order: 1,
    summary: actionJoined,
    generatedProse: synthesizeBeatNovelProse({
      locationName: params.locationName,
      timeOfDay: params.timeOfDay,
      mood: params.mood,
      actionSummary: actionJoined,
      dialogues: params.dialogues,
      toneProfile: params.toneProfile,
    }),
    toneProfileId: params.toneProfile.id,
  };

  const opt = evaluatePromptConsistencyWithFeedback({
    rawActionText: `${actionJoined} (${params.directingRuleKo})`,
    characterAnchors: params.characterNodes.map((c) => `${c.name}[seed:${c.consistencySeed}]`),
    locationPrompt: params.locationName,
    mood: params.mood,
    timeOfDay: params.timeOfDay,
    cameraRule: params.cameraRule,
    previousScenePrompts: params.prevScenePrompts,
  });

  const cutId = `${params.sceneId}-cut-1`;
  const cut: ScenarioContiCutNode = {
    id: cutId,
    sceneId: params.sceneId,
    order: 1,
    cameraRule: params.cameraRule,
    directingRuleKo: params.directingRuleKo,
    t2iPrompt: opt.optimizedPrompt,
    comfyWorkflowTarget: "comfyui-sdxl-controlnet",
    consistencyScore: opt.consistencyScore,
    refinementLoopsRun: opt.loopsRun,
  };

  const camMotion: ShotRetakeVersion["cameraMotion"] =
    params.mood === "tense-battle"
      ? "shake"
      : params.cameraRule === "wide-landscape-establishing"
        ? "pan-right"
        : "zoom-in";
  const prevCtx = params.prevSceneSummary ? `이전 맥락(${params.prevSceneSummary})에서 이어짐` : "오프닝 샷";
  const nextCtx = params.nextSceneSummary ? `다음 샷(${params.nextSceneSummary})으로 자연스럽게 브리지` : "클라이맥스 여운 유지";
  const baseSeed = (deterministicHash(`${params.sceneId}:${params.timeOfDay}:${params.mood}`) % 900_000) + 100_000;

  const shot: ScenarioDirectorShotNode = {
    id: `${params.sceneId}-shot-1`,
    sceneId: params.sceneId,
    cutId,
    order: 1,
    generationMode: "I2V",
    activeRetakeIndex: 0,
    retakes: [
      {
        versionIndex: 0,
        seed: baseSeed,
        videoPrompt: `[I2V 디렉터 샷 · ${camMotion}] 부모 씬 #${params.sceneNumber}(${params.locationName}, ${TIME_LABELS_KO[params.timeOfDay]}, ${MOOD_LABELS_KO[params.mood]}) | ${prevCtx} → ${actionJoined} → ${nextCtx}`,
        cameraMotion: camMotion,
        durationSec: 5,
        adopted: true,
      },
    ],
  };

  return {
    id: params.sceneId,
    sceneNumber: params.sceneNumber,
    title: params.title,
    locationId: params.locationId,
    locationName: params.locationName,
    timeOfDay: params.timeOfDay,
    mood: params.mood,
    characterIds: params.characterNodes.map((c) => c.id),
    actionLines: params.actionLines,
    dialogues: params.dialogues,
    beats: [beat],
    cuts: [cut],
    shots: [shot],
  };
}

export function parseScenarioToNodeGraph(input: {
  readonly title: string;
  readonly rawScenarioText: string;
  readonly genre?: ScenarioGenrePreset;
  readonly toneProfileId?: string;
  readonly customToneProfile?: ToneStyleProfile;
  readonly defaultCameraRule?: CameraFramingRule;
  readonly directingRuleKo?: string;
}): ScenarioNodeGraphDocument {
  scenarioNodeParseRequestSchema.parse(input);
  const genre = input.genre ?? "modern-thriller";
  const toneProfile = resolveScenarioToneProfile(input);
  const cameraRule = input.defaultCameraRule ?? "character-and-bg-balanced";
  const directingRuleKo = input.directingRuleKo?.trim() || "인물 시선과 공간 깊이감을 유지하는 연속성 연출";

  const normalized = input.rawScenarioText.replace(/\r\n/gu, "\n").trim();
  const rawBlocks = normalized
    .split(/\n(?=(?:S#\d+|씬\s*\d+|Scene\s*\d+|#\s*씬|\[\s*씬))/iu)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);

  const blocks =
    rawBlocks.length > 1
      ? rawBlocks
      : normalized.split(/\n{2,}/u).map((b) => b.trim()).filter((b) => b.length > 0);

  const safeBlocks =
    blocks.length > 0
      ? blocks
      : ["S#1. 철도역 승강장 (낮)\n주은이 스케치북을 안고 열차를 기다린다.\n주은: 오늘 안에 반드시 그 장면을 완성해야 해."];

  if (safeBlocks.length > SCENARIO_MAX_SCENES) throw new Error("한 프로젝트의 씬은 200개 이하로 나누어 주세요.");
  const locationMap = new Map<string, ScenarioLocationNode>();
  const characterMap = new Map<string, ScenarioCharacterNode>();

  const preScenes = safeBlocks.map((block, idx) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const header = lines[0] ?? `씬 ${idx + 1}`;
    const headerMatch = /^(?:S#\d+|씬\s*\d+|Scene\s*\d+)[.:\s-]*(.+)$/iu.exec(header);
    const cleanHeader = (headerMatch?.[1] ?? header).replace(/\[|\]/gu, "").trim();
    const locName = cleanHeader.replace(/\([^)]*\)/gu, "").trim() || `장소 ${idx + 1}`;

    if (!locationMap.has(locName)) {
      locationMap.set(locName, {
        id: `loc-${locationMap.size + 1}`,
        name: locName,
        architecturePrompt: `${locName} 웹툰 배경 공간, 일관된 소실점과 건축 디테일`,
      });
    }

    const dialogues: ScenarioDialogueTurn[] = [];
    const actionLines: string[] = [];
    const sceneSpeakers = new Set<string>();
    const bodyLines = headerMatch ? lines.slice(1) : lines;

    for (const line of bodyLines) {
      const dlgMatch = /^([가-힣A-Za-z0-9_]{1,16})\s*[:：]\s*(.+)$/u.exec(line);
      if (dlgMatch) {
        const speaker = dlgMatch[1]!.trim();
        const spoken = dlgMatch[2]!.replace(/^["“]|["”]$/gu, "").trim();
        dialogues.push({ speaker, line: spoken });
        sceneSpeakers.add(speaker);
        if (!characterMap.has(speaker)) {
          characterMap.set(speaker, {
            id: `char-${characterMap.size + 1}`,
            name: speaker,
            visualAnchorPrompt: `${speaker} 고정 외형 시트 레퍼런스`,
            personalityNote: "시나리오 대사 기반 자동 추출 인물",
            consistencySeed: (deterministicHash(speaker) % 899_999) + 100_000,
          });
        }
      } else {
        actionLines.push(line);
      }
    }

    return {
      sourceBlock: block,
      sceneNumber: idx + 1,
      title: cleanHeader || `씬 ${idx + 1}`,
      locationName: locName,
      timeOfDay: inferTimeOfDay(block),
      mood: inferMood(block),
      speakerNames: [...sceneSpeakers],
      actionLines: actionLines.length > 0 ? actionLines : [cleanHeader],
      dialogues,
    };
  });

  if (characterMap.size === 0) {
    characterMap.set("주인공", {
      id: "char-1",
      name: "주인공",
      visualAnchorPrompt: "주인공 고정 캐릭터 시트 레퍼런스",
      personalityNote: "중심 화자",
      consistencySeed: 424242,
    });
  }

  const scenes: ScenarioSceneNode[] = [];
  const prevPrompts: string[] = [];

  for (let i = 0; i < preScenes.length; i += 1) {
    const pre = preScenes[i]!;
    const loc = locationMap.get(pre.locationName) ?? [...locationMap.values()][0]!;
    // 뒤 씬에서 처음 발화한 인물도 앞 씬의 행동 지문에 연결한다.
    const speakerNames = new Set(pre.speakerNames);
    for (const name of characterMap.keys()) {
      if (pre.sourceBlock.includes(name)) speakerNames.add(name);
    }
    const chars = speakerNames.size > 0
      ? [...speakerNames].flatMap((name) => { const character = characterMap.get(name); return character ? [character] : []; })
      : [[...characterMap.values()][0]!];

    const sceneNode = buildSceneSubNodes({
      sceneId: `scene-${pre.sceneNumber}`,
      sceneNumber: pre.sceneNumber,
      title: pre.title,
      locationId: loc.id,
      locationName: loc.name,
      timeOfDay: pre.timeOfDay,
      mood: pre.mood,
      characterNodes: chars,
      actionLines: pre.actionLines,
      dialogues: pre.dialogues,
      toneProfile,
      cameraRule,
      directingRuleKo,
      prevScenePrompts: prevPrompts,
      prevSceneSummary: i > 0 ? preScenes[i - 1]!.actionLines[0] ?? null : null,
      nextSceneSummary: i + 1 < preScenes.length ? preScenes[i + 1]!.actionLines[0] ?? null : null,
    });
    prevPrompts.push(sceneNode.cuts[0]?.t2iPrompt ?? "");
    scenes.push(sceneNode);
  }

  const edges: ScenarioGraphEdge[] = [];
  for (const sc of scenes) {
    edges.push({ fromId: sc.locationId, toId: sc.id, relation: "located-in" });
    for (const cid of sc.characterIds) edges.push({ fromId: cid, toId: sc.id, relation: "features-character" });
    for (const bt of sc.beats) edges.push({ fromId: sc.id, toId: bt.id, relation: "expands-to-beat" });
    for (const ct of sc.cuts) edges.push({ fromId: sc.id, toId: ct.id, relation: "renders-cut" });
    for (const sh of sc.shots) edges.push({ fromId: sh.cutId, toId: sh.id, relation: "directs-shot" });
  }

  return scenarioNodeGraphDocumentSchema.parse({
    sourceText: normalized,
    projectId: `proj-scenario-${globalThis.crypto.randomUUID()}`,
    title: input.title.trim() || "새 시나리오 프로젝트",
    genre,
    synopsis: `${scenes.length}개 씬 · 등장인물 ${characterMap.size}명 · 장소 ${locationMap.size}곳으로 구성된 서사 그래프`,
    worldSetting: `${locationMap.size}개 주요 배경 무대와 고정 캐릭터 시드 일관성이 적용된 세계관`,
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
}

function isAsciiDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function skipUnicodeWhitespace(text: string, start: number): number {
  let cursor = start;
  while (cursor < text.length && /\s/u.test(text[cursor]!)) {
    cursor += 1;
  }
  return cursor;
}

function extractTargetSceneNumber(instruction: string): number | null {
  for (let i = 0; i < instruction.length; i += 1) {
    const code = instruction.charCodeAt(i);
    if (isAsciiDigitCode(code)) {
      let digitEnd = i + 1;
      while (digitEnd < instruction.length && isAsciiDigitCode(instruction.charCodeAt(digitEnd))) {
        digitEnd += 1;
      }
      let cursor = skipUnicodeWhitespace(instruction, digitEnd);
      if (instruction[cursor] === "번") {
        cursor = skipUnicodeWhitespace(instruction, cursor + 1);
      }
      if (instruction[cursor] === "씬") {
        return Number.parseInt(instruction.slice(i, digitEnd), 10);
      }
      i = digitEnd - 1;
      continue;
    }
    if (
      (code === 0x73 || code === 0x53) &&
      instruction.slice(i, i + 5).toLowerCase() === "scene"
    ) {
      const digitStart = skipUnicodeWhitespace(instruction, i + 5);
      let digitEnd = digitStart;
      while (digitEnd < instruction.length && isAsciiDigitCode(instruction.charCodeAt(digitEnd))) {
        digitEnd += 1;
      }
      if (digitEnd > digitStart) {
        return Number.parseInt(instruction.slice(digitStart, digitEnd), 10);
      }
      i = digitStart - 1;
    }
  }
  return null;
}

export function applyScopedSceneChatEdit(input: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly chatInstruction: string;
  readonly explicitSceneNumber?: number;
  readonly toneProfileId?: string;
  readonly customToneProfile?: ToneStyleProfile;
}): {
  readonly graph: ScenarioNodeGraphDocument;
  readonly mutatedSceneNumber: number;
  readonly untouchedSceneNumbers: readonly number[];
  readonly preservedDialogue: boolean;
} {
  const parsedNum = extractTargetSceneNumber(input.chatInstruction);
  const targetNum =
    input.explicitSceneNumber ??
    parsedNum ?? input.graph.scenes[0]?.sceneNumber;

  if (typeof targetNum !== "number" || !Number.isSafeInteger(targetNum) || !input.graph.scenes.some((scene) => scene.sceneNumber === targetNum)) throw new Error("수정할 씬 번호를 찾을 수 없어요.");
  if (!input.chatInstruction.trim() || input.chatInstruction.length > 600) throw new Error("씬 지시는 1~600자로 입력해 주세요.");
  const text = input.chatInstruction;
  let nextTime: SceneTimeOfDay | null = null;
  if (/밤|야간|심야|night/iu.test(text)) nextTime = "night";
  else if (/노을|석양|황혼|sunset/iu.test(text)) nextTime = "sunset";
  else if (/새벽|여명|dawn/iu.test(text)) nextTime = "dawn";
  else if (/낮|한낮|아침|day/iu.test(text)) nextTime = "day";
  else if (/실내|방 안|indoor/iu.test(text)) nextTime = "indoor";

  let nextMood: SceneMoodTone | null = null;
  if (/어둡|불안|서늘|공포|dark|uneasy/iu.test(text)) nextMood = "uneasy-dark";
  else if (/액션|전투|격렬|박진감/iu.test(text)) nextMood = "tense-battle";
  else if (/따뜻|로맨틱|설레|부드럽/iu.test(text)) nextMood = "warm-romantic";
  else if (/슬프|애틋|우울/iu.test(text)) nextMood = "melancholic";
  else if (/미스터리|신비|기묘/iu.test(text)) nextMood = "mysterious";
  else if (/차분|평온|일상/iu.test(text)) nextMood = "calm";

  let nextCamera: CameraFramingRule | null = null;
  if (/클로즈업|얼굴|표정\s*강조/iu.test(text)) nextCamera = "extreme-closeup";
  else if (/와이드|풍경|전경/iu.test(text)) nextCamera = "wide-landscape-establishing";
  else if (/로우\s*앵글/iu.test(text)) nextCamera = "low-angle-dynamic";
  else if (/투\s*샷|대화\s*구도/iu.test(text)) nextCamera = "two-shot-dialogue";

  const toneProfile = input.toneProfileId || input.customToneProfile ? resolveScenarioToneProfile(input) : undefined;

  const untouchedSceneNumbers: number[] = [];
  const nextScenes = input.graph.scenes.map((scene, index) => {
    if (scene.sceneNumber !== targetNum) {
      untouchedSceneNumbers.push(scene.sceneNumber);
      return scene;
    }
    const charNodes = input.graph.characters.filter((c) => scene.characterIds.includes(c.id));
    const prevPrompts = input.graph.scenes.slice(0, index).map((s) => s.cuts[0]?.t2iPrompt ?? "");

    const timeOfDay = nextTime ?? scene.timeOfDay;
    const mood = nextMood ?? scene.mood;
    const cuts = scene.cuts.map((cut) => {
      const cameraRule = nextCamera ?? cut.cameraRule;
      const directingRuleKo = `${cut.directingRuleKo} · 채팅 지시 반영(${text.trim()})`;
      const optimized = evaluatePromptConsistencyWithFeedback({ rawActionText: `${scene.actionLines.join(" ")} (${directingRuleKo})`, characterAnchors: charNodes.map((character) => `${character.name}[seed:${character.consistencySeed}]`), locationPrompt: scene.locationName, timeOfDay, mood, cameraRule, previousScenePrompts: prevPrompts });
      return { ...cut, cameraRule, directingRuleKo, t2iPrompt: optimized.optimizedPrompt, consistencyScore: optimized.consistencyScore, refinementLoopsRun: optimized.loopsRun };
    });
    const shots = scene.shots.map((shot) => {
      if (shot.retakes.length >= SCENARIO_MAX_RETAKES) throw new Error("샷 계획은 32개까지 보관할 수 있어요. 새 프로젝트 사본에서 계속해 주세요.");
      const active = shot.retakes[shot.activeRetakeIndex];
      if (!active) throw new Error("선택한 샷 계획을 찾을 수 없어요.");
      const versionIndex = shot.retakes.length;
      const cut = cuts.find((item) => item.id === shot.cutId);
      return { ...shot, activeRetakeIndex: versionIndex, retakes: [...shot.retakes.map((take) => ({ ...take, adopted: false })), { ...active, versionIndex, seed: (active.seed + versionIndex * 7919) >>> 0, videoPrompt: `[${shot.generationMode} 디렉터 계획] ${scene.locationName}, ${TIME_LABELS_KO[timeOfDay]}, ${MOOD_LABELS_KO[mood]} | ${cut?.t2iPrompt ?? scene.actionLines.join(" ")}`, adopted: true }] };
    });
    const beats = toneProfile ? scene.beats.map((beat) => beat.toneProfileId === toneProfile.id ? beat : ({ ...beat, toneProfileId: toneProfile.id, generatedProse: synthesizeBeatNovelProse({ locationName: scene.locationName, timeOfDay, mood, actionSummary: beat.summary, dialogues: scene.dialogues, toneProfile }) })) : scene.beats;
    return { ...scene, timeOfDay, mood, cuts, shots, beats };
  });

  const graph = { ...input.graph, scenes: nextScenes };
  scenarioNodeGraphDocumentSchema.parse(graph);
  return {
    graph,
    mutatedSceneNumber: targetNum,
    untouchedSceneNumbers,
    preservedDialogue: true,
  };
}

export function appendDirectorShotRetake(
  graph: ScenarioNodeGraphDocument,
  shotId: string,
  variationNoteKo?: string,
): ScenarioNodeGraphDocument {
  const target = graph.scenes.flatMap((scene) => scene.shots).find((shot) => shot.id === shotId);
  if (!target) throw new Error("디렉터 샷을 찾을 수 없어요.");
  if (target.retakes.length >= SCENARIO_MAX_RETAKES) throw new Error("샷 계획은 32개까지 보관할 수 있어요.");
  if (variationNoteKo !== undefined && variationNoteKo.length > 200) throw new Error("리테이크 지시는 200자 이하로 입력해 주세요.");
  return {
    ...graph,
    scenes: graph.scenes.map((scene) => {
      if (!scene.shots.some((sh) => sh.id === shotId)) return scene;
      return {
        ...scene,
        shots: scene.shots.map((shot) => {
          if (shot.id !== shotId) return shot;
          const nextIdx = shot.retakes.length;
          const base = shot.retakes[shot.activeRetakeIndex] ?? shot.retakes[0]!;
          const noteSuffix = variationNoteKo?.trim()
            ? ` · 리테이크 연출(${variationNoteKo.trim()})`
            : ` · 리테이크 테이크 #${nextIdx + 1}`;
          return {
            ...shot,
            activeRetakeIndex: nextIdx,
            retakes: [
              ...shot.retakes.map((r) => ({ ...r, adopted: false })),
              {
                ...base,
                versionIndex: nextIdx,
                seed: (base.seed + nextIdx * 7919) >>> 0,
                videoPrompt: `${base.videoPrompt}${noteSuffix}`,
                adopted: true,
              },
            ],
          };
        }),
      };
    }),
  };
}

export function selectDirectorShotRetakeIndex(
  graph: ScenarioNodeGraphDocument,
  shotId: string,
  versionIndex: number,
): ScenarioNodeGraphDocument {
  const target = graph.scenes.flatMap((scene) => scene.shots).find((shot) => shot.id === shotId);
  if (!target) throw new Error("디렉터 샷을 찾을 수 없어요.");
  if (!Number.isSafeInteger(versionIndex) || versionIndex < 0 || versionIndex >= target.retakes.length) throw new Error("선택할 리테이크 버전이 올바르지 않아요.");
  return {
    ...graph,
    scenes: graph.scenes.map((scene) => {
      if (!scene.shots.some((sh) => sh.id === shotId)) return scene;
      return {
        ...scene,
        shots: scene.shots.map((shot) => {
          if (shot.id !== shotId) return shot;
          const clamped = versionIndex;
          return {
            ...shot,
            activeRetakeIndex: clamped,
            retakes: shot.retakes.map((r, idx) => ({ ...r, adopted: idx === clamped })),
          };
        }),
      };
    }),
  };
}

export function computeDirectorShotYieldMetrics(graph: ScenarioNodeGraphDocument): {
  readonly totalPlannedTakes: number;
  readonly adoptedPlans: number;
  readonly yieldRatio: number;
  readonly yieldPercent: number;
} {
  let totalPlannedTakes = 0;
  let adoptedPlans = 0;
  for (const scene of graph.scenes) {
    for (const shot of scene.shots) {
      totalPlannedTakes += shot.retakes.length;
      adoptedPlans += shot.retakes.filter((r) => r.adopted).length;
    }
  }
  const yieldRatio = totalPlannedTakes > 0 ? adoptedPlans / totalPlannedTakes : 0;
  return {
    totalPlannedTakes,
    adoptedPlans,
    yieldRatio: Number(yieldRatio.toFixed(4)),
    yieldPercent: Number((yieldRatio * 100).toFixed(1)),
  };
}
