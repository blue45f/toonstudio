/**
 * 공개 분기형 웹툰·2.5D 인터랙티브 리더 순수 상태 엔진.
 *
 * DOM·네트워크 의존성 없이 세로 스크롤 경로(trail), 조건부 선택지/핫스팟 해금,
 * moodTag 기반 감정 스탯(romance/tension/mystery), 엔딩 도감을 계산한다.
 * 모든 조건·플래그 지시어는 기존 strict 스키마의 moodTag 및 hotspot.captionKo 안에서 안전하게 파싱한다.
 */

import {
  computeBranchingNarrativeVersion,
  type BranchingNarrativeChoice,
  type BranchingNarrativeGraph,
  type BranchingNarrativeHotspot,
  type BranchingNarrativeNode,
} from "@toonstudio/contracts/branching-narrative-graph";

const MAX_STAT_DELTA = 10;

export type BranchingReaderStatKey = "romance" | "tension" | "mystery";

export interface BranchingReaderStats {
  readonly romance: number;
  readonly tension: number;
  readonly mystery: number;
}

export type BranchingConditionSpec =
  | { readonly kind: "flag"; readonly flagId: string }
  | {
      readonly kind: "stat-min";
      readonly stat: BranchingReaderStatKey;
      readonly alias: "aff" | BranchingReaderStatKey;
      readonly min: number;
    };

export interface ParsedMoodDirectives {
  readonly displayMood: string | null;
  readonly conditions: readonly BranchingConditionSpec[];
  readonly statDeltas: BranchingReaderStats;
  readonly flagGrants: readonly string[];
}

export interface ParsedHotspotCaption {
  readonly cleanCaption: string;
  readonly conditions: readonly BranchingConditionSpec[];
  readonly flagGrants: readonly string[];
}

export interface BranchingConditionEvaluation {
  readonly unlocked: boolean;
  readonly unmetConditions: readonly BranchingConditionSpec[];
  readonly reasonKo: string | null;
}

export interface BranchingReaderTrailStep {
  readonly nodeId: string;
  readonly viaChoiceId?: string;
  readonly viaHotspotId?: string;
  readonly activatedHotspotIds: readonly string[];
}

export interface BranchingReaderState {
  readonly graphVersion: string;
  readonly currentNodeId: string;
  readonly trail: readonly BranchingReaderTrailStep[];
  readonly visitedNodeIds: readonly string[];
  readonly chosenChoiceIds: readonly string[];
  readonly triggeredHotspotIds: readonly string[];
  readonly flags: ReadonlySet<string>;
  readonly stats: BranchingReaderStats;
  readonly activeCaption: string | null;
  readonly lastSfxAudioId: string | null;
}

export interface HotspotTriggerOutcome {
  readonly state: BranchingReaderState;
  readonly unlocked: boolean;
  readonly reasonKo: string | null;
  readonly captionText: string | null;
  readonly sfxAudioId: string | null;
  readonly navigatedToNodeId: string | null;
}

export interface EndingCodexEntry {
  readonly nodeId: string;
  readonly order: number;
  readonly unlocked: boolean;
  readonly title: string;
  readonly endingTag: string | null;
  readonly summary: string | null;
}

export interface EndingCodexSummary {
  readonly graphVersion: string;
  readonly unlockedEndingIds: readonly string[];
  readonly unlockedCount: number;
  readonly totalEndingCount: number;
  readonly completionRatio: number;
  readonly entries: readonly EndingCodexEntry[];
}

const MOOD_TO_STAT: Readonly<Record<string, BranchingReaderStatKey>> = Object.freeze({
  romance: "romance",
  aff: "romance",
  affection: "romance",
  sweet: "romance",
  tension: "tension",
  battle: "tension",
  action: "tension",
  thriller: "tension",
  dramatic: "tension",
  mystery: "mystery",
  melancholy: "mystery",
  suspense: "mystery",
});

const STAT_LABEL_KO: Readonly<Record<"aff" | BranchingReaderStatKey, string>> = Object.freeze({
  aff: "호감도",
  romance: "설렘",
  tension: "긴장감",
  mystery: "미스터리",
});

const DISPLAY_MOOD_LABELS_KO: Readonly<Record<string, string>> = Object.freeze({
  romance: "설렘",
  tension: "긴장",
  mystery: "미스터리",
  battle: "액션",
  action: "액션",
  daily: "일상",
  comedy: "코미디",
  melancholy: "여운",
  dramatic: "극적 전개",
  calm: "차분함",
});

export function moodDisplayLabelKo(moodKey: string | null | undefined): string | null {
  if (!moodKey) return null;
  return DISPLAY_MOOD_LABELS_KO[moodKey.toLowerCase()] ?? null;
}

function parseConditionToken(token: string): BranchingConditionSpec | null {
  const reqMatch = /^req:([A-Za-z0-9_-]{1,48})$/u.exec(token);
  if (reqMatch?.[1]) return { kind: "flag", flagId: reqMatch[1] };

  const statMatch = /^(aff|romance|tension|mystery)>=(-?\d{1,3})$/iu.exec(token);
  if (statMatch?.[1] && statMatch[2]) {
    const alias = statMatch[1].toLowerCase() as "aff" | BranchingReaderStatKey;
    const stat: BranchingReaderStatKey = alias === "aff" ? "romance" : alias;
    const min = Number.parseInt(statMatch[2], 10);
    if (Number.isFinite(min)) return { kind: "stat-min", stat, alias, min };
  }
  return null;
}

/**
 * strict 스키마의 moodTag(최대 40자)에서 감정 태그, 스탯 증감, 플래그 부여,
 * 조건부 해금 지시어(`req:<id>`, `aff>=N`, `romance>=N`, `tension>=N`, `mystery>=N`)를 파싱한다.
 */
export function parseMoodTagDirectives(moodTag: string | undefined): ParsedMoodDirectives {
  const zero: BranchingReaderStats = { romance: 0, tension: 0, mystery: 0 };
  if (!moodTag || !moodTag.trim()) {
    return { displayMood: null, conditions: [], statDeltas: zero, flagGrants: [] };
  }
  const tokens = moodTag.split(/[|;,\s]+/u).map((part) => part.trim()).filter(Boolean);
  let displayMood: string | null = null;
  const conditions: BranchingConditionSpec[] = [];
  const flagGrants: string[] = [];
  let romance = 0;
  let tension = 0;
  let mystery = 0;

  for (const token of tokens) {
    const cond = parseConditionToken(token);
    if (cond) {
      conditions.push(cond);
      continue;
    }
    const grantMatch = /^(?:set|flag):([A-Za-z0-9_-]{1,48})$/u.exec(token);
    if (grantMatch?.[1]) {
      flagGrants.push(grantMatch[1]);
      continue;
    }
    const deltaMatch = /^(aff|romance|tension|mystery)([+-]\d{1,2})$/iu.exec(token);
    if (deltaMatch?.[1] && deltaMatch[2]) {
      const key = deltaMatch[1].toLowerCase();
      const rawDelta = Number.parseInt(deltaMatch[2], 10);
      const bounded = Math.max(-MAX_STAT_DELTA, Math.min(MAX_STAT_DELTA, rawDelta));
      const statKey: BranchingReaderStatKey = key === "aff" ? "romance" : (key as BranchingReaderStatKey);
      if (statKey === "romance") romance += bounded;
      else if (statKey === "tension") tension += bounded;
      else mystery += bounded;
      if (!displayMood) displayMood = statKey;
      continue;
    }
    const lower = token.toLowerCase();
    const mappedStat = MOOD_TO_STAT[lower];
    if (mappedStat) {
      if (mappedStat === "romance") romance += 1;
      else if (mappedStat === "tension") tension += 1;
      else mystery += 1;
      if (!displayMood) displayMood = lower;
    } else if (!displayMood && /^[A-Za-z0-9_-]+$/u.test(lower)) {
      displayMood = lower;
    }
  }

  return { displayMood, conditions, statDeltas: { romance, tension, mystery }, flagGrants };
}

/**
 * 핫스팟 captionKo 선두의 `[req:...|aff>=2]` 지시어를 분리해 표시 문구와 해금 조건을 얻는다.
 */
export function parseHotspotCaptionDirectives(captionKo: string | undefined): ParsedHotspotCaption {
  const raw = (captionKo ?? "").trim();
  const match = /^\[([^\]]{1,80})\]\s*([\s\S]*)$/u.exec(raw);
  if (!match?.[1]) return { cleanCaption: raw, conditions: [], flagGrants: [] };

  const tokens = match[1].split(/[|;,\s]+/u).map((part) => part.trim()).filter(Boolean);
  const conditions: BranchingConditionSpec[] = [];
  const flagGrants: string[] = [];
  for (const token of tokens) {
    const cond = parseConditionToken(token);
    if (cond) {
      conditions.push(cond);
      continue;
    }
    const grantMatch = /^(?:set|flag):([A-Za-z0-9_-]{1,48})$/u.exec(token);
    if (grantMatch?.[1]) flagGrants.push(grantMatch[1]);
  }
  if (conditions.length === 0 && flagGrants.length === 0) {
    return { cleanCaption: raw, conditions: [], flagGrants: [] };
  }
  return { cleanCaption: (match[2] ?? "").trim(), conditions, flagGrants };
}

/** 노드의 그림책 핫스팟과 직접 핫스팟을 중복 없이 합친다. */
export function getNodeHotspots(node: BranchingNarrativeNode): readonly BranchingNarrativeHotspot[] {
  const seen = new Set<string>();
  const result: BranchingNarrativeHotspot[] = [];
  for (const hs of [...(node.pictureBook?.hotspots ?? []), ...(node.hotspots ?? [])]) {
    if (seen.has(hs.id)) continue;
    seen.add(hs.id);
    result.push(hs);
  }
  return result;
}

/** trail 배열에서 모든 방문 노드·선택·플래그·감정 스탯을 결정적으로 재계산한다. */
export function replayBranchingReaderTrail(
  graph: BranchingNarrativeGraph,
  trail: readonly BranchingReaderTrailStep[],
  activeCaption: string | null = null,
  lastSfxAudioId: string | null = null,
): BranchingReaderState {
  const graphVersion = computeBranchingNarrativeVersion(graph);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const visitedNodeIds: string[] = [];
  const chosenChoiceIds: string[] = [];
  const triggeredHotspotIds: string[] = [];
  const flags = new Set<string>();
  let romance = 0;
  let tension = 0;
  let mystery = 0;

  const applyDeltas = (deltas: BranchingReaderStats, grants: readonly string[]) => {
    romance += deltas.romance;
    tension += deltas.tension;
    mystery += deltas.mystery;
    for (const flag of grants) flags.add(flag);
  };

  for (let index = 0; index < trail.length; index += 1) {
    const step = trail[index]!;
    const prevStep = index > 0 ? trail[index - 1] : null;
    if (prevStep && step.viaChoiceId) {
      const choice = nodeById.get(prevStep.nodeId)?.choices.find((item) => item.id === step.viaChoiceId);
      if (choice) {
        chosenChoiceIds.push(choice.id);
        flags.add(choice.id);
        const parsedChoice = parseMoodTagDirectives(choice.moodTag);
        applyDeltas(parsedChoice.statDeltas, parsedChoice.flagGrants);
      }
    }
    if (prevStep && step.viaHotspotId) {
      const prevNode = nodeById.get(prevStep.nodeId);
      const hs = prevNode ? getNodeHotspots(prevNode).find((item) => item.id === step.viaHotspotId) : undefined;
      if (hs) {
        triggeredHotspotIds.push(hs.id);
        flags.add(hs.id);
        for (const flag of parseHotspotCaptionDirectives(hs.captionKo).flagGrants) flags.add(flag);
      }
    }

    const node = nodeById.get(step.nodeId);
    if (!node) continue;
    visitedNodeIds.push(node.id);
    flags.add(node.id);
    const parsedNode = parseMoodTagDirectives(node.moodTag);
    applyDeltas(parsedNode.statDeltas, parsedNode.flagGrants);

    const nodeHotspots = getNodeHotspots(node);
    for (const hsId of step.activatedHotspotIds) {
      const hs = nodeHotspots.find((item) => item.id === hsId);
      if (!hs) continue;
      triggeredHotspotIds.push(hs.id);
      flags.add(hs.id);
      for (const flag of parseHotspotCaptionDirectives(hs.captionKo).flagGrants) flags.add(flag);
    }
  }

  return {
    graphVersion,
    currentNodeId: trail.at(-1)?.nodeId ?? graph.startNodeId,
    trail,
    visitedNodeIds,
    chosenChoiceIds,
    triggeredHotspotIds,
    flags,
    stats: { romance, tension, mystery },
    activeCaption,
    lastSfxAudioId,
  };
}

/** 그래프의 시작 노드에서 새 세로 스크롤 읽기 상태를 만든다. */
export function createInitialBranchingReaderState(graph: BranchingNarrativeGraph): BranchingReaderState {
  const startId = graph.nodes.some((node) => node.id === graph.startNodeId)
    ? graph.startNodeId
    : (graph.nodes[0]?.id ?? "");
  const initialTrail: readonly BranchingReaderTrailStep[] = startId
    ? [{ nodeId: startId, activatedHotspotIds: [] }]
    : [];
  return replayBranchingReaderTrail(graph, initialTrail);
}

function formatUnmetConditionKo(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
  condition: BranchingConditionSpec,
): string {
  if (condition.kind === "stat-min") {
    return `${STAT_LABEL_KO[condition.alias]} ${condition.min} 이상 필요해요 (현재 ${state.stats[condition.stat]})`;
  }
  const targetNode = graph.nodes.find((node) => node.id === condition.flagId);
  if (targetNode) return `‘${targetNode.title || targetNode.id}’ 장면을 먼저 거쳐야 열려요.`;
  for (const node of graph.nodes) {
    const hs = getNodeHotspots(node).find((item) => item.id === condition.flagId);
    if (hs) {
      const clean = parseHotspotCaptionDirectives(hs.captionKo).cleanCaption;
      return clean ? `‘${clean.slice(0, 24)}’ 단서를 먼저 확인해야 열려요.` : "숨겨진 단서를 먼저 확인해야 열려요.";
    }
  }
  return `‘${condition.flagId}’ 조건을 먼저 달성해야 열려요.`;
}

function evaluateConditions(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
  conditions: readonly BranchingConditionSpec[],
): BranchingConditionEvaluation {
  if (conditions.length === 0) return { unlocked: true, unmetConditions: [], reasonKo: null };
  const unmet = conditions.filter((cond) =>
    cond.kind === "flag"
      ? !(
          state.flags.has(cond.flagId)
          || state.visitedNodeIds.includes(cond.flagId)
          || state.chosenChoiceIds.includes(cond.flagId)
          || state.triggeredHotspotIds.includes(cond.flagId)
        )
      : state.stats[cond.stat] < cond.min,
  );
  if (unmet.length === 0) return { unlocked: true, unmetConditions: [], reasonKo: null };
  return {
    unlocked: false,
    unmetConditions: unmet,
    reasonKo: unmet.map((cond) => formatUnmetConditionKo(graph, state, cond)).join(" · "),
  };
}

/** 선택지의 조건부 해금 여부와 잠금 사유를 계산한다. */
export function evaluateChoiceAvailability(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
  choice: BranchingNarrativeChoice,
): BranchingConditionEvaluation {
  const choiceConds = parseMoodTagDirectives(choice.moodTag).conditions;
  const targetNode = graph.nodes.find((node) => node.id === choice.targetNodeId);
  const targetConds = targetNode ? parseMoodTagDirectives(targetNode.moodTag).conditions : [];
  return evaluateConditions(graph, state, [...choiceConds, ...targetConds]);
}

/** 핫스팟의 조건부 해금 여부와 잠금 사유를 계산한다. */
export function evaluateHotspotAvailability(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
  hotspot: BranchingNarrativeHotspot,
): BranchingConditionEvaluation {
  const captionConds = parseHotspotCaptionDirectives(hotspot.captionKo).conditions;
  const targetNode =
    hotspot.action === "goto-node" && hotspot.targetNodeId
      ? graph.nodes.find((node) => node.id === hotspot.targetNodeId)
      : undefined;
  const targetConds = targetNode ? parseMoodTagDirectives(targetNode.moodTag).conditions : [];
  return evaluateConditions(graph, state, [...captionConds, ...targetConds]);
}

/** 현재 노드의 선택지를 고르고 다음 장면으로 진행한다. 잠겨 있거나 대상이 없으면 상태를 유지한다. */
export function selectReaderChoice(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
  choiceId: string,
): BranchingReaderState {
  const currentNode = graph.nodes.find((node) => node.id === state.currentNodeId);
  const choice = currentNode?.choices.find((item) => item.id === choiceId);
  if (!choice || !graph.nodes.some((node) => node.id === choice.targetNodeId)) return state;
  if (!evaluateChoiceAvailability(graph, state, choice).unlocked) return state;

  return replayBranchingReaderTrail(
    graph,
    [...state.trail, { nodeId: choice.targetNodeId, viaChoiceId: choice.id, activatedHotspotIds: [] }],
    null,
    null,
  );
}

/** 현재 노드의 핫스팟(`show-caption` / `play-sfx` / `goto-node`)을 실행한다. */
export function triggerReaderHotspot(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
  hotspotId: string,
): HotspotTriggerOutcome {
  const currentNode = graph.nodes.find((node) => node.id === state.currentNodeId);
  const hotspot = currentNode ? getNodeHotspots(currentNode).find((item) => item.id === hotspotId) : undefined;
  if (!hotspot) {
    return { state, unlocked: false, reasonKo: "핫스팟을 찾지 못했어요.", captionText: null, sfxAudioId: null, navigatedToNodeId: null };
  }

  const check = evaluateHotspotAvailability(graph, state, hotspot);
  if (!check.unlocked) {
    return { state, unlocked: false, reasonKo: check.reasonKo, captionText: null, sfxAudioId: null, navigatedToNodeId: null };
  }

  const parsedCaption = parseHotspotCaptionDirectives(hotspot.captionKo);
  if (hotspot.action === "goto-node" && hotspot.targetNodeId) {
    if (!graph.nodes.some((node) => node.id === hotspot.targetNodeId)) {
      return { state, unlocked: false, reasonKo: "이동할 장면이 아직 연결되지 않았어요.", captionText: null, sfxAudioId: null, navigatedToNodeId: null };
    }
    const nextState = replayBranchingReaderTrail(
      graph,
      [...state.trail, { nodeId: hotspot.targetNodeId, viaHotspotId: hotspot.id, activatedHotspotIds: [] }],
      parsedCaption.cleanCaption || null,
      null,
    );
    return {
      state: nextState,
      unlocked: true,
      reasonKo: null,
      captionText: parsedCaption.cleanCaption || null,
      sfxAudioId: null,
      navigatedToNodeId: hotspot.targetNodeId,
    };
  }

  const lastStep = state.trail.at(-1);
  const updatedTrail: readonly BranchingReaderTrailStep[] = lastStep
    ? [
        ...state.trail.slice(0, -1),
        {
          ...lastStep,
          activatedHotspotIds: lastStep.activatedHotspotIds.includes(hotspot.id)
            ? lastStep.activatedHotspotIds
            : [...lastStep.activatedHotspotIds, hotspot.id],
        },
      ]
    : state.trail;

  const sfxAudioId = hotspot.action === "play-sfx" ? (hotspot.sfxAudioId ?? null) : null;
  const captionText =
    parsedCaption.cleanCaption || (hotspot.action === "play-sfx" ? "효과음을 재생했어요." : "장면 설명을 확인했어요.");
  const nextState = replayBranchingReaderTrail(graph, updatedTrail, captionText, sfxAudioId);
  return { state: nextState, unlocked: true, reasonKo: null, captionText, sfxAudioId, navigatedToNodeId: null };
}

/** 직전 선택지·이동 한 단계를 되돌리고 스탯·플래그를 정확히 복원한다. */
export function stepBackOneChoice(
  graph: BranchingNarrativeGraph,
  state: BranchingReaderState,
): BranchingReaderState {
  if (state.trail.length <= 1) return state;
  return replayBranchingReaderTrail(graph, state.trail.slice(0, -1), null, null);
}

/** 처음 장면부터 다시 읽기 상태를 생성한다. */
export function restartBranchingReader(graph: BranchingNarrativeGraph): BranchingReaderState {
  return createInitialBranchingReaderState(graph);
}

/** 도달한 엔딩 노드 ID를 중복 없이 반영한다. */
export function recordUnlockedEnding(
  graph: BranchingNarrativeGraph,
  unlockedEndingIds: readonly string[],
  nodeId: string,
): readonly string[] {
  const validEndingIds = new Set(graph.nodes.filter((node) => node.kind === "ending").map((node) => node.id));
  const next = new Set(unlockedEndingIds.filter((id) => validEndingIds.has(id)));
  if (validEndingIds.has(nodeId)) next.add(nodeId);
  return [...next];
}

/** 엔딩 도감 요약(해금 수, 전체 엔딩 수, 달성률, 미발견 스포일러 방지 항목)을 계산한다. */
export function computeEndingCodexSummary(
  graph: BranchingNarrativeGraph,
  unlockedEndingIds: readonly string[],
): EndingCodexSummary {
  const graphVersion = computeBranchingNarrativeVersion(graph);
  const endingNodes = graph.nodes.filter((node) => node.kind === "ending");
  const unlockedSet = new Set(unlockedEndingIds.filter((id) => endingNodes.some((node) => node.id === id)));
  const entries: EndingCodexEntry[] = endingNodes.map((node, index) => {
    const unlocked = unlockedSet.has(node.id);
    return {
      nodeId: node.id,
      order: index + 1,
      unlocked,
      title: unlocked ? (node.title || `엔딩 #${index + 1}`) : `미발견 엔딩 #${index + 1}`,
      endingTag: unlocked ? (node.endingTag ?? null) : null,
      summary: unlocked ? (node.summary ?? null) : null,
    };
  });
  const unlockedIds = endingNodes.filter((node) => unlockedSet.has(node.id)).map((node) => node.id);
  const totalEndingCount = endingNodes.length;
  return {
    graphVersion,
    unlockedEndingIds: unlockedIds,
    unlockedCount: unlockedIds.length,
    totalEndingCount,
    completionRatio: totalEndingCount === 0 ? 0 : unlockedIds.length / totalEndingCount,
    entries,
  };
}
