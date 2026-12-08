/**
 * Service Knowledge & Intent Dependency Graph (`studio-feature-graph.ts`).
 *
 * - 사용자 자연어 목표("웹툰 컷 그리기", "3D 배경+캐릭터 배치", "가상 스튜디오 회의", "방음 부스",
 *   "크레딧·구독 예측", "자동 마감 점검")를 실제 정본 라우트·스튜디오 도구·실행 명령·AI 프롬프트로
 *   0ms대에 결정적으로 연결한다.
 * - 모든 워크플로 간선(`dependsOn`, `nextSteps`)은 비순환 DAG이며, 시작 진입점(`STUDIO_FEATURE_ENTRY_ROOTS`)에서
 *   모든 기능 노드로 도달 가능하다(고아 노드·끊어진 링크 0건).
 */

import {
  STUDIO_FEATURE_ENTRY_ROOTS,
  STUDIO_FEATURE_NODES,
  type StudioFeatureCategory,
  type StudioFeatureNode,
} from "./studio-feature-nodes";

export {
  STUDIO_FEATURE_ENTRY_ROOTS,
  STUDIO_FEATURE_NODES,
  type StudioFeatureCategory,
  type StudioFeatureNode,
};

const NODE_BY_ID: ReadonlyMap<string, StudioFeatureNode> = new Map(
  STUDIO_FEATURE_NODES.map((node) => [node.id, node]),
);

export function featureNodeById(id: string): StudioFeatureNode | null {
  return NODE_BY_ID.get(id) ?? null;
}

export interface StudioIntentContextPromptInput {
  readonly basePrompt: string;
  readonly intentTitle?: string;
  readonly roleLabel?: string | null;
  readonly goalLabels?: readonly string[];
  readonly contextFragments?: readonly string[];
  readonly maxLength?: number;
}

/**
 * 자연어 의도·역할·작품 맥락 단서를 길이 상한(기본 300자) 안에 중복 없이 합성한다.
 */
export function composeIntentContextPrompt(
  input: StudioIntentContextPromptInput,
): string {
  const maxLength =
    typeof input.maxLength === "number" && Number.isFinite(input.maxLength) && input.maxLength > 20
      ? Math.floor(input.maxLength)
      : 300;
  let prompt = input.basePrompt.trim().slice(0, maxLength);

  const appendIfFits = (fragment: string): void => {
    const clean = fragment.trim();
    if (!clean || prompt.includes(clean)) return;
    const candidate = prompt ? `${prompt}, ${clean}` : clean;
    if (candidate.length <= maxLength) {
      prompt = candidate;
    }
  };

  if (input.intentTitle) appendIfFits(`작업: ${input.intentTitle}`);
  if (input.roleLabel) appendIfFits(`역할: ${input.roleLabel}`);
  if (input.goalLabels && input.goalLabels.length > 0) {
    appendIfFits(`목표: ${input.goalLabels.slice(0, 2).join("·")}`);
  }
  for (const fragment of input.contextFragments ?? []) {
    appendIfFits(fragment);
  }
  return prompt;
}

function normalizeText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[~!@#$%^&*()_=+[\]{}|;:'",.<>?/\\-]+/gu, " ")
    .replace(/\s+/gu, " ");
}

const KOREAN_PARTICLE_SUFFIX_RE =
  /(?:에서|으로|에게|한테|까지|부터|처럼|보다|라고|하고|이랑|이랑|랑|와|과|은|는|이|가|을|를|에|의|로|도|만)$/u;

const KOREAN_VERB_STEM_EQUIVALENTS: readonly [RegExp, readonly string[]][] = [
  [/놓기|놓아|배치|올리기|세우기|앉히기/u, ["배치", "놓기"]],
  [/들어가기|입장|참여|접속|모이기/u, ["회의", "부스", "입장", "들어가기"]],
  [/계산|산출|예측|얼마|소모/u, ["계산", "예측", "소모"]],
  [/점검|체크|검사|검수|확인|마감/u, ["점검", "마감", "검수"]],
  [/그리기|드로잉|스케치|펜선|수채화|채색|칠하기/u, ["그리기", "펜선", "수채화", "채색"]],
  [/회의|미팅|화상|공유/u, ["회의", "팀", "가상"]],
  [/방음|무음|조용|차음|부스|집중/u, ["방음", "부스", "무음", "집중"]],
];

function expandKoreanQueryTokens(normalized: string): readonly string[] {
  if (!normalized) return [];
  const rawTokens = normalized.split(" ").filter(Boolean);
  const expanded = new Set<string>();

  for (const token of rawTokens) {
    expanded.add(token);
    const stripped = token.replace(KOREAN_PARTICLE_SUFFIX_RE, "");
    if (stripped.length >= 2) {
      expanded.add(stripped);
    }
    for (const [pattern, synonyms] of KOREAN_VERB_STEM_EQUIVALENTS) {
      if (pattern.test(token)) {
        for (const syn of synonyms) expanded.add(syn);
      }
    }
  }
  return [...expanded];
}

export interface StudioIntentRouteMatch {
  readonly node: StudioFeatureNode;
  readonly score: number;
  readonly confidence: number;
  readonly matchedSignals: readonly string[];
  readonly reasonKo: string;
  readonly compiledPrompt: string;
  readonly nextNode: StudioFeatureNode | null;
}

export interface RouteNaturalLanguageIntentOptions {
  readonly limit?: number;
  readonly minScore?: number;
  readonly roleLabel?: string | null;
  readonly goalLabels?: readonly string[];
  readonly contextFragments?: readonly string[];
}

/**
 * 한국어·영어 자연어 목표 문장을 서비스 기능 그래프 노드로 즉시 라우팅한다.
 */
export function routeNaturalLanguageIntent(
  query: string,
  options: RouteNaturalLanguageIntentOptions = {},
): readonly StudioIntentRouteMatch[] {
  const normalized = normalizeText(query);
  if (!normalized) return [];

  const limit = Math.max(1, Math.min(8, Math.floor(options.limit ?? 4)));
  const minScore = typeof options.minScore === "number" ? options.minScore : 12;
  const compactQuery = normalized.replace(/\s+/gu, "");
  const tokens = expandKoreanQueryTokens(normalized);

  const matches: StudioIntentRouteMatch[] = [];

  for (const node of STUDIO_FEATURE_NODES) {
    let score = 0;
    const matchedSignals: string[] = [];

    const cleanTitle = normalizeText(node.titleKo);
    const compactTitle = cleanTitle.replace(/\s+/gu, "");
    if (cleanTitle === normalized || compactTitle === compactQuery) {
      score += 140;
      matchedSignals.push(node.titleKo);
    } else if (cleanTitle.includes(normalized) || compactTitle.includes(compactQuery)) {
      score += 85;
      matchedSignals.push(node.titleKo);
    }

    for (const phrase of node.intentPhrases) {
      const cleanPhrase = normalizeText(phrase);
      const compactPhrase = cleanPhrase.replace(/\s+/gu, "");
      if (cleanPhrase === normalized || compactPhrase === compactQuery) {
        score += 135;
        matchedSignals.push(phrase);
      } else if (
        normalized.includes(cleanPhrase)
        || cleanPhrase.includes(normalized)
        || compactQuery.includes(compactPhrase)
      ) {
        score += 78;
        matchedSignals.push(phrase);
      }
    }

    let keywordHits = 0;
    for (const keyword of node.keywords) {
      const cleanKw = normalizeText(keyword);
      if (!cleanKw) continue;
      if (tokens.some((tok) => tok === cleanKw)) {
        score += cleanKw.length >= 3 ? 28 : 22;
        keywordHits += 1;
        if (!matchedSignals.includes(keyword)) matchedSignals.push(keyword);
      } else if (
        (cleanKw.length >= 2 && compactQuery.includes(cleanKw))
        || tokens.some((tok) => tok.length >= 2 && cleanKw.length >= 2 && (tok.includes(cleanKw) || cleanKw.includes(tok)))
      ) {
        score += 14;
        keywordHits += 1;
        if (!matchedSignals.includes(keyword)) matchedSignals.push(keyword);
      }
    }

    // 다중 키워드가 한 의도에 동시에 걸리면 복합 문장 의도 신뢰도를 크게 높인다.
    if (keywordHits >= 2) {
      score += Math.min(48, keywordHits * 12);
    }

    if (score >= minScore) {
      const nextId = node.nextSteps[0];
      const nextNode = nextId ? featureNodeById(nextId) : null;
      const confidence = Math.min(0.99, Math.round((score / 150) * 100) / 100);
      const signalLabel = matchedSignals.slice(0, 3).join(" · ");
      const reasonKo = signalLabel
        ? `'${signalLabel}' 의도와 연결된 ${node.titleKo} 흐름이에요.`
        : node.summaryKo;

      matches.push({
        node,
        score,
        confidence,
        matchedSignals: matchedSignals.slice(0, 4),
        reasonKo,
        compiledPrompt: composeIntentContextPrompt({
          basePrompt: node.aiPromptTemplate,
          intentTitle: node.titleKo,
          roleLabel: options.roleLabel,
          goalLabels: options.goalLabels,
          contextFragments: options.contextFragments,
        }),
        nextNode,
      });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.node.id.localeCompare(b.node.id);
  });

  return matches.slice(0, limit);
}

export interface StudioNextStepContext {
  readonly currentPath?: string;
  readonly role?: string | null;
  readonly goals?: readonly string[];
  readonly experienceLevel?: "beginner" | "experienced" | "professional" | null;
  readonly collaborationMode?: "solo" | "team" | null;
  readonly accountContext?: "individual" | "education" | "studio" | null;
  readonly recentNodeIds?: readonly string[];
  readonly limit?: number;
}

export interface StudioNextStepRecommendation {
  readonly node: StudioFeatureNode;
  readonly score: number;
  readonly reasonKo: string;
  readonly isFastestNextStep: boolean;
}

/**
 * 현재 경로·역할·목표·협업 성향을 바탕으로 가장 막힘 없는 다음 1단계 작업을 추천한다.
 */
export function recommendNextFeatureSteps(
  context: StudioNextStepContext = {},
): readonly StudioNextStepRecommendation[] {
  const limit = Math.max(1, Math.min(6, Math.floor(context.limit ?? 3)));
  const currentPath = context.currentPath ? context.currentPath.split(/[?#]/u, 1)[0] : "";
  const recentSet = new Set(context.recentNodeIds ?? []);

  const currentNode = currentPath
    ? STUDIO_FEATURE_NODES.find((node) => node.route.split(/[?#]/u, 1)[0] === currentPath) ?? null
    : null;
  const downstreamSet = new Set(currentNode?.nextSteps ?? []);

  const scored = STUDIO_FEATURE_NODES
    .filter((node) => node.id !== currentNode?.id)
    .map((node) => {
      let score = 10;
      const reasons: string[] = [];

      if (downstreamSet.has(node.id)) {
        score += 45;
        reasons.push("지금 작업에서 바로 이어지는 다음 단계");
      }

      if (context.role && node.roleAffinities.includes(context.role)) {
        score += 30;
        reasons.push("선택한 역할 중심 작업");
      }

      const matchingGoals = (context.goals ?? []).filter((goal) => node.goalAffinities.includes(goal));
      if (matchingGoals.length > 0) {
        score += matchingGoals.length * 24;
        reasons.push("설정한 제작 목표와 일치");
      }

      if (context.collaborationMode === "team" || context.accountContext === "studio") {
        if (node.id === "virtual-studio-meeting" || node.id === "auto-deadline-preflight") {
          score += 22;
          reasons.push("팀 협업·마감 흐름 우선");
        }
      } else if (context.experienceLevel === "beginner") {
        if (node.id === "draw-webtoon-panels" || node.id === "ai-creative-director" || node.id === "creator-start-hub") {
          score += 18;
        }
      } else if (context.experienceLevel === "professional") {
        if (node.id === "auto-deadline-preflight" || node.id === "stage-3d-background-character" || node.id === "soundproof-focus-booth") {
          score += 16;
        }
      }

      if (recentSet.has(node.id)) {
        score -= 12;
      }

      const reasonKo =
        reasons[0]
        ?? (node.id === "draw-webtoon-panels"
          ? "바로 캔버스를 열어 한 컷 그리기를 시작해요."
          : node.summaryKo);

      return { node, score, reasonKo };
    });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.node.id.localeCompare(b.node.id);
  });

  return scored.slice(0, limit).map((entry, index) => ({
    ...entry,
    isFastestNextStep: index === 0,
  }));
}

export interface StudioFeatureGraphIntegrityReport {
  readonly ok: boolean;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly cycles: readonly (readonly string[])[];
  readonly orphanNodeIds: readonly string[];
  readonly missingReferences: readonly string[];
  readonly duplicateIds: readonly string[];
}

/**
 * 서비스 기능 그래프의 비순환(DAG) 성질, 진입점 도달성, 참조 무결성을 자체 검증한다.
 */
export function verifyFeatureGraphIntegrity(
  nodes: readonly StudioFeatureNode[] = STUDIO_FEATURE_NODES,
  entryRoots: readonly string[] = STUDIO_FEATURE_ENTRY_ROOTS,
): StudioFeatureGraphIntegrityReport {
  const idCounts = new Map<string, number>();
  for (const node of nodes) {
    idCounts.set(node.id, (idCounts.get(node.id) ?? 0) + 1);
  }
  const duplicateIds = [...idCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id);

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const missingReferences: string[] = [];
  const forwardAdjacency = new Map<string, Set<string>>();
  for (const node of nodes) forwardAdjacency.set(node.id, new Set());

  let edgeCount = 0;
  for (const node of nodes) {
    for (const depId of node.dependsOn) {
      if (!byId.has(depId)) {
        missingReferences.push(`${node.id}.dependsOn -> ${depId}`);
      } else {
        forwardAdjacency.get(depId)!.add(node.id);
        edgeCount += 1;
      }
    }
    for (const nextId of node.nextSteps) {
      if (!byId.has(nextId)) {
        missingReferences.push(`${node.id}.nextSteps -> ${nextId}`);
      } else {
        forwardAdjacency.get(node.id)!.add(nextId);
        edgeCount += 1;
      }
    }
  }

  // 3-color DFS cycle detection on unified forward workflow graph
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  function dfs(nodeId: string): void {
    color.set(nodeId, 1);
    stack.push(nodeId);
    for (const target of forwardAdjacency.get(nodeId) ?? []) {
      const targetColor = color.get(target) ?? 0;
      if (targetColor === 1) {
        const cycleStart = stack.indexOf(target);
        cycles.push([...stack.slice(cycleStart), target]);
      } else if (targetColor === 0) {
        dfs(target);
      }
    }
    stack.pop();
    color.set(nodeId, 2);
  }

  for (const node of nodes) {
    if ((color.get(node.id) ?? 0) === 0) {
      dfs(node.id);
    }
  }

  // Reachability BFS from entry roots
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const rootId of entryRoots) {
    if (!byId.has(rootId)) {
      missingReferences.push(`entryRoot:${rootId}`);
    } else if (!visited.has(rootId)) {
      visited.add(rootId);
      queue.push(rootId);
    }
  }
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of forwardAdjacency.get(current) ?? []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }

  const orphanNodeIds = nodes
    .map((node) => node.id)
    .filter((id) => !visited.has(id));

  return {
    ok:
      duplicateIds.length === 0
      && missingReferences.length === 0
      && cycles.length === 0
      && orphanNodeIds.length === 0,
    nodeCount: nodes.length,
    edgeCount,
    cycles,
    orphanNodeIds,
    missingReferences,
    duplicateIds,
  };
}
