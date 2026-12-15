/**
 * 질문-응답형 서사 비트·클리셰/반전 긴장도 진단기 및 크로스미디어 세계관 파급효과(Blast-Radius) 승인 게이트.
 *
 * - 원고 정책은 엄격 불리언(=== true / === false)으로 로컬 전용·AI 비학습을 강제 검증한다.
 * - 세계관 파급효과는 도달 가능 서브그래프에서 노드별 최대 severityWeight(1/2/3 엄격 검증)를 집계하고
 *   3-색 DFS로 형제 간 순환 참조까지 완전 탐지하며 깊이 절단 시 Fail-Closed(ok: false, truncated: true)로 차단한다.
 * - 정본 승격은 도메인 분리 키("canon-v1") HMAC + revision 바인딩 + consumedTokenIds 리플레이 차단을 강제한다.
 */

import {
  compareCodeUnits, constantTimeEqual, deriveDomainSigningKey,
  hasUnsafeIdentifierChars, hmacSha256Hex, serializeCanonicalFields, sha256Hex,
} from "./hmac-sha256-primitives";

export const STORY_ACT_ORDER = ["hook", "setup", "conflict", "twist", "cliffhanger"] as const;
export type StoryActId = (typeof STORY_ACT_ORDER)[number];

export const STORY_ACT_LABELS_KO: Readonly<Record<StoryActId, string>> = {
  hook: "1막 · 도입 훅", setup: "2막 · 전개", conflict: "3막 · 갈등",
  twist: "4막 · 반전", cliffhanger: "5막 · 클리프행어",
};

export interface StoryGuidingQuestion {
  readonly questionId: string; readonly act: StoryActId; readonly promptKo: string; readonly craftHintKo: string;
}

export const STORY_BEAT_GUIDING_QUESTIONS: readonly StoryGuidingQuestion[] = [
  { questionId: "q-hook-1", act: "hook", promptKo: "첫 3컷 안에서 독자가 멈춰 설 결정적 이상 징후는 무엇인가요?", craftHintKo: "설명 문장보다 인물의 즉각적인 표정·행동 대조가 스크롤 이탈을 줄입니다." },
  { questionId: "q-setup-1", act: "setup", promptKo: "주인공이 이번 화에서 지켜야 할 구체적 목표와 제약 조건은 무엇인가요?", craftHintKo: "시간 제한이나 잃을 대가를 드러내면 후반 갈등의 무게가 올라갑니다." },
  { questionId: "q-conflict-1", act: "conflict", promptKo: "적대 세력 또는 관계 균열이 주인공의 선택을 어떻게 막아서나요?", craftHintKo: "단순한 방해보다 주인공의 신념과 충돌하는 딜레마가 몰입을 높입니다." },
  { questionId: "q-twist-1", act: "twist", promptKo: "독자의 예상을 뒤집되 앞선 단서와 맞물리는 진실은 무엇인가요?", craftHintKo: "복선 회수와 감정적 충격이 동시에 터질 때 반전 체감도가 가장 큽니다." },
  { questionId: "q-cliffhanger-1", act: "cliffhanger", promptKo: "다음 화를 바로 누르게 만들 미해결 질문과 마지막 컷 구도는 무엇인가요?", craftHintKo: "사건의 결말이 아니라 새로운 위험의 시작 지점에서 화면을 끊습니다." },
];

export interface ManuscriptPrivacyPolicy {
  readonly storageScope: "device-local-only" | "cloud-sync";
  readonly localOnlyNoTrain: boolean;
  readonly externalTrainingOptIn: boolean;
  readonly telemetryPayloadExport: boolean;
}

export interface PrivacyPolicyValidationResult { readonly ok: boolean; readonly violationsKo: readonly string[] }

export interface StoryBeatItem {
  readonly beatId: string; readonly act: StoryActId; readonly title: string; readonly questionAnswer: string;
  readonly tensionScore: number; readonly twistIntensity: number;
  readonly clicheTags: readonly string[]; readonly estimatedPanels: number;
}

export interface StoryClicheAlert {
  readonly beatId: string; readonly act: StoryActId; readonly severity: "warn" | "high";
  readonly matchedTags: readonly string[]; readonly reasonKo: string;
}

export interface TensionCurvePoint {
  readonly index: number; readonly beatId: string; readonly act: StoryActId; readonly xPercent: number;
  readonly tensionScore: number; readonly twistIntensity: number; readonly hasClicheAlert: boolean;
}

export interface EpisodeTensionDiagnosisResult {
  readonly ok: boolean; readonly blockingErrorsKo: readonly string[]; readonly privacyVerified: boolean;
  readonly episodeTitle: string; readonly totalPanels: number; readonly averageTension: number;
  readonly tensionRange: number; readonly actAverages: Readonly<Record<StoryActId, number>>;
  readonly clicheDensityScore: number; readonly twistFreshnessScore: number;
  readonly clicheAlerts: readonly StoryClicheAlert[]; readonly curvePoints: readonly TensionCurvePoint[];
  readonly recommendationsKo: readonly string[];
}

export type CrossMediaDomain = "canon-rule" | "novel" | "webtoon" | "game" | "video";
export type BlastRadiusSeverity = "low" | "medium" | "high" | "critical";
export type CanonApproverRole = "creator-owner" | "editor" | "assistant";
export type CanonPromotionFailureCode =
  | "BLAST_SIMULATION_FAILED" | "MISSING_APPROVAL_TOKEN" | "INVALID_SIGNING_KEY"
  | "UNAUTHORIZED_ROLE" | "FUTURE_APPROVAL_TIMESTAMP" | "TOKEN_EXPIRED" | "TOKEN_REPLAYED"
  | "PROPOSAL_MISMATCH" | "REVISION_MISMATCH" | "DIGEST_MISMATCH" | "SIGNATURE_MISMATCH";

export const CROSS_MEDIA_DOMAIN_LABELS_KO: Readonly<Record<CrossMediaDomain, string>> = {
  "canon-rule": "핵심 세계관 규칙", novel: "원작 소설", webtoon: "웹툰 컷·대사",
  game: "게임 시나리오·퀘스트", video: "영상·애니매틱",
};

export interface CanonEntityNode {
  readonly nodeId: string; readonly label: string; readonly domain: CrossMediaDomain;
  readonly referenceCode: string; readonly summary: string; readonly currentValue: string; readonly revision: number;
}

export interface CanonDependencyEdge {
  readonly fromId: string; readonly toId: string; readonly relationLabelKo: string; readonly severityWeight: 1 | 2 | 3;
}

export interface CanonWorldGraph {
  readonly workId: string; readonly nodes: readonly CanonEntityNode[]; readonly edges: readonly CanonDependencyEdge[];
}

export interface CanonChangeProposal {
  readonly proposalId: string; readonly targetNodeId: string; readonly fieldLabelKo: string;
  readonly beforeValue: string; readonly afterValue: string; readonly proposerName: string; readonly rationaleKo: string;
}

export interface ImpactedCanonNodeItem {
  readonly nodeId: string; readonly label: string; readonly domain: CrossMediaDomain; readonly referenceCode: string;
  readonly hopDistance: number; readonly severityWeight: 1 | 2 | 3; readonly viaRelationKo: string;
}

export interface CanonBlastRadiusSimulation {
  readonly ok: boolean; readonly truncated: boolean; readonly errorKo: string | null;
  readonly proposalId: string; readonly targetNodeId: string; readonly targetRevision: number;
  readonly impactedItems: readonly ImpactedCanonNodeItem[];
  readonly impactedCountByDomain: Readonly<Record<CrossMediaDomain, number>>;
  readonly detectedCycles: readonly (readonly string[])[]; readonly blastRadiusSeverity: BlastRadiusSeverity;
  readonly impactScore: number; readonly blastDigestHex: string; readonly warningSummaryKo: string;
}

export interface CanonApprovalToken {
  readonly tokenId: string; readonly proposalId: string; readonly targetNodeId: string;
  readonly targetRevision: number; readonly approverId: string; readonly approverRole: CanonApproverRole;
  readonly approvedAtMs: number; readonly expiresAtMs: number;
  readonly blastDigestHex: string; readonly afterValueDigestHex: string; readonly signatureHex: string;
}

export type CanonPromotionResult =
  | {
      readonly promoted: true; readonly updatedGraph: CanonWorldGraph; readonly promotedNode: CanonEntityNode;
      readonly consumedTokenIds: readonly string[]; readonly auditDigestHex: string; readonly messageKo: string;
    }
  | {
      readonly promoted: false; readonly reasonCode: CanonPromotionFailureCode;
      readonly updatedGraph: CanonWorldGraph; readonly consumedTokenIds: readonly string[]; readonly messageKo: string;
    };

export const MAX_CANON_TRAVERSAL_DEPTH = 32;

function isValidSeverityWeight(weight: unknown): weight is 1 | 2 | 3 {
  return weight === 1 || weight === 2 || weight === 3;
}

/** 원고의 기기 로컬 보관 및 AI 비학습 정책을 엄격 불리언으로 검증한다. */
export function validateLocalNoTrainPolicy(policy: ManuscriptPrivacyPolicy): PrivacyPolicyValidationResult {
  const violationsKo: string[] = [];
  if (policy.storageScope !== "device-local-only") {
    violationsKo.push("원고 보관 범위는 100% 기기 로컬 전용(device-local-only)으로 잠겨 있어야 합니다.");
  }
  if (policy.localOnlyNoTrain !== true) {
    violationsKo.push("AI 비학습(localOnlyNoTrain) 보증이 엄격 true 상태여야 원고를 분석할 수 있습니다.");
  }
  if (policy.externalTrainingOptIn !== false) {
    violationsKo.push("외부 모델 학습 동의(externalTrainingOptIn)가 엄격 false여야 실행할 수 있습니다.");
  }
  if (policy.telemetryPayloadExport !== false) {
    violationsKo.push("원고 본문 외부 전송(telemetryPayloadExport)이 엄격 false여야 실행할 수 있습니다.");
  }
  return { ok: violationsKo.length === 0, violationsKo };
}

/** 에피소드 5막 긴장도 곡선과 클리셰 집중 구간을 진단한다. */
export function diagnoseEpisodeTensionAndCliche(params: {
  readonly episodeTitle: string; readonly privacyPolicy: ManuscriptPrivacyPolicy; readonly beats: readonly StoryBeatItem[];
}): EpisodeTensionDiagnosisResult {
  const { episodeTitle, privacyPolicy, beats } = params;
  const emptyAverages: Record<StoryActId, number> = { hook: 0, setup: 0, conflict: 0, twist: 0, cliffhanger: 0 };

  const privacyCheck = validateLocalNoTrainPolicy(privacyPolicy);
  if (!privacyCheck.ok) {
    return {
      ok: false, blockingErrorsKo: privacyCheck.violationsKo, privacyVerified: false, episodeTitle,
      totalPanels: 0, averageTension: 0, tensionRange: 0, actAverages: emptyAverages,
      clicheDensityScore: 0, twistFreshnessScore: 0, clicheAlerts: [], curvePoints: [], recommendationsKo: [],
    };
  }

  const blockingErrorsKo: string[] = [];
  if (beats.length === 0) blockingErrorsKo.push("진단할 서사 비트가 최소 1개 이상 필요합니다.");
  for (const beat of beats) {
    if (!STORY_ACT_ORDER.includes(beat.act)) {
      blockingErrorsKo.push(`[${beat.title}] 유효하지 않은 막(act: ${String(beat.act)})이 지정되었습니다.`);
    }
    if (!Number.isFinite(beat.tensionScore) || beat.tensionScore < 0 || beat.tensionScore > 100) {
      blockingErrorsKo.push(`[${beat.title}] 긴장도 점수는 0~100 사이의 유한 숫자여야 합니다.`);
    }
    if (!Number.isFinite(beat.twistIntensity) || beat.twistIntensity < 0 || beat.twistIntensity > 100) {
      blockingErrorsKo.push(`[${beat.title}] 반전 강도는 0~100 사이의 유한 숫자여야 합니다.`);
    }
    if (!Number.isSafeInteger(beat.estimatedPanels) || beat.estimatedPanels <= 0) {
      blockingErrorsKo.push(`[${beat.title}] 예상 컷 수는 1 이상의 정수여야 합니다.`);
    }
  }
  if (blockingErrorsKo.length > 0) {
    return {
      ok: false, blockingErrorsKo, privacyVerified: true, episodeTitle, totalPanels: 0,
      averageTension: 0, tensionRange: 0, actAverages: emptyAverages,
      clicheDensityScore: 0, twistFreshnessScore: 0, clicheAlerts: [], curvePoints: [], recommendationsKo: [],
    };
  }

  const actSums: Record<StoryActId, { sum: number; count: number }> = {
    hook: { sum: 0, count: 0 }, setup: { sum: 0, count: 0 }, conflict: { sum: 0, count: 0 },
    twist: { sum: 0, count: 0 }, cliffhanger: { sum: 0, count: 0 },
  };
  let totalPanels = 0; let totalTension = 0; let totalTwist = 0; let totalClicheTags = 0;
  let minTension = 100; let maxTension = 0;
  const clicheAlerts: StoryClicheAlert[] = [];
  const alertedBeatIds = new Set<string>();

  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i];
    const normalizedTags = beat.clicheTags.map((tag) => tag.trim()).filter(Boolean);
    const prevTags = i > 0 ? new Set(beats[i - 1].clicheTags.map((tag) => tag.trim()).filter(Boolean)) : new Set<string>();
    const repeatedTags = normalizedTags.filter((tag) => prevTags.has(tag));

    totalPanels += beat.estimatedPanels;
    totalTension += beat.tensionScore;
    totalTwist += beat.twistIntensity;
    totalClicheTags += normalizedTags.length;
    minTension = Math.min(minTension, beat.tensionScore);
    maxTension = Math.max(maxTension, beat.tensionScore);
    actSums[beat.act].sum += beat.tensionScore;
    actSums[beat.act].count += 1;

    if (repeatedTags.length > 0 || normalizedTags.length >= 2) {
      const severity = repeatedTags.length > 0 || normalizedTags.length >= 3 || beat.twistIntensity < 35 ? "high" : "warn";
      alertedBeatIds.add(beat.beatId);
      clicheAlerts.push({
        beatId: beat.beatId, act: beat.act, severity,
        matchedTags: repeatedTags.length > 0 ? repeatedTags : normalizedTags,
        reasonKo: repeatedTags.length > 0
          ? `[${beat.title}] 직전 비트와 동일한 클리셰(${repeatedTags.join(", ")})가 연속 사용되어 예측 가능성이 높습니다.`
          : `[${beat.title}] 단일 구간에 클리셰 ${normalizedTags.length}건(${normalizedTags.join(", ")})이 몰려 있어 반전 강도를 보강해야 합니다.`,
      });
    }
  }

  const actAverages: Record<StoryActId, number> = {
    hook: actSums.hook.count > 0 ? Math.round(actSums.hook.sum / actSums.hook.count) : 0,
    setup: actSums.setup.count > 0 ? Math.round(actSums.setup.sum / actSums.setup.count) : 0,
    conflict: actSums.conflict.count > 0 ? Math.round(actSums.conflict.sum / actSums.conflict.count) : 0,
    twist: actSums.twist.count > 0 ? Math.round(actSums.twist.sum / actSums.twist.count) : 0,
    cliffhanger: actSums.cliffhanger.count > 0 ? Math.round(actSums.cliffhanger.sum / actSums.cliffhanger.count) : 0,
  };
  const averageTension = Math.round(totalTension / beats.length);
  const tensionRange = Math.round(maxTension - minTension);
  const clicheDensityScore = Math.min(100, Math.round((totalClicheTags / beats.length) * 35));
  const twistFreshnessScore = Math.max(0, Math.min(100, Math.round(totalTwist / beats.length - clicheDensityScore * 0.35)));

  const recommendationsKo: string[] = [];
  if (tensionRange < 20) recommendationsKo.push("에피소드 전체 긴장도 진폭이 20점 미만으로 평탄합니다. 갈등·반전 막의 낙차를 키워 주세요.");
  if (actSums.twist.count > 0 && actSums.setup.count > 0 && actAverages.twist <= actAverages.setup) {
    recommendationsKo.push("반전 막 긴장도가 전개 막보다 낮거나 같습니다. 복선 회수 타이밍에 인물의 선택 대가를 강조해 주세요.");
  }
  if (actSums.cliffhanger.count > 0 && actAverages.cliffhanger < 70) {
    recommendationsKo.push("클리프행어 긴장도가 70점 미만입니다. 마지막 컷을 미해결 위험 지점에서 끊어 다음 화 전환율을 높이세요.");
  }
  if (clicheAlerts.length > 0) recommendationsKo.push(`클리셰 집중 구간 ${clicheAlerts.length}건을 다른 동기나 역전 전개로 비틀어 주세요.`);
  if (recommendationsKo.length === 0) {
    recommendationsKo.push("5막 긴장도 곡선과 반전 신선도가 균형 잡혀 있습니다. 현재 컷 배분으로 콘티를 진행해도 좋습니다.");
  }

  return {
    ok: true, blockingErrorsKo: [], privacyVerified: true, episodeTitle, totalPanels,
    averageTension, tensionRange, actAverages, clicheDensityScore, twistFreshnessScore, clicheAlerts,
    curvePoints: beats.map((beat, index) => ({
      index, beatId: beat.beatId, act: beat.act,
      xPercent: beats.length === 1 ? 50 : Math.round((index / (beats.length - 1)) * 100),
      tensionScore: Math.round(beat.tensionScore), twistIntensity: Math.round(beat.twistIntensity),
      hasClicheAlert: alertedBeatIds.has(beat.beatId),
    })),
    recommendationsKo,
  };
}

/** 3-색 DFS로 도달 가능 서브그래프의 형제 간 사이클까지 모든 순환 참조를 결정론적으로 수집한다. */
function detectCyclesInReachableSubgraph(
  reachableIds: ReadonlySet<string>,
  adjacency: ReadonlyMap<string, readonly CanonDependencyEdge[]>,
  startNodeId: string,
): readonly (readonly string[])[] {
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seenKeys = new Set<string>();

  const dfs = (nodeId: string): void => {
    color.set(nodeId, 1);
    stack.push(nodeId);
    const edges = [...(adjacency.get(nodeId) ?? [])].sort((a, b) => compareCodeUnits(a.toId, b.toId));
    for (const edge of edges) {
      if (!reachableIds.has(edge.toId)) continue;
      const targetColor = color.get(edge.toId) ?? 0;
      if (targetColor === 1) {
        const startIdx = stack.indexOf(edge.toId);
        if (startIdx >= 0) {
          const cycle = [...stack.slice(startIdx), edge.toId];
          const key = serializeCanonicalFields(cycle);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            cycles.push(cycle);
          }
        }
      } else if (targetColor === 0) {
        dfs(edge.toId);
      }
    }
    stack.pop();
    color.set(nodeId, 2);
  };

  dfs(startNodeId);
  for (const id of [...reachableIds].sort(compareCodeUnits)) {
    if ((color.get(id) ?? 0) === 0) dfs(id);
  }
  cycles.sort((a, b) => compareCodeUnits(serializeCanonicalFields(a), serializeCanonicalFields(b)));
  return cycles;
}

/** 크로스미디어 세계관 설정 1건 변경 시 최대 가중치 집계·완전 사이클 탐지·깊이 절단 차단으로 파급효과를 계산한다. */
export function simulateCanonBlastRadius(graph: CanonWorldGraph, proposal: CanonChangeProposal): CanonBlastRadiusSimulation {
  const emptyDomainCounts: Record<CrossMediaDomain, number> = { "canon-rule": 0, novel: 0, webtoon: 0, game: 0, video: 0 };
  const proposalId = typeof proposal.proposalId === "string" ? proposal.proposalId.trim() : "";
  const targetNodeId = typeof proposal.targetNodeId === "string" ? proposal.targetNodeId.trim() : "";
  const fail = (errorKo: string, truncated = false, rev = 0): CanonBlastRadiusSimulation => ({
    ok: false, truncated, errorKo, proposalId, targetNodeId, targetRevision: rev, impactedItems: [],
    impactedCountByDomain: emptyDomainCounts, detectedCycles: [], blastRadiusSeverity: "low", impactScore: 0,
    blastDigestHex: sha256Hex(serializeCanonicalFields(["blast-err-v1", proposalId, targetNodeId, errorKo])),
    warningSummaryKo: errorKo,
  });

  if (!proposalId || !targetNodeId || hasUnsafeIdentifierChars(proposalId) || hasUnsafeIdentifierChars(targetNodeId)) {
    return fail("제안 ID 또는 대상 노드 ID가 비어 있거나 허용되지 않은 문자를 포함합니다.");
  }

  const nodeMap = new Map<string, CanonEntityNode>();
  for (const node of graph.nodes) {
    if (!node.nodeId.trim() || hasUnsafeIdentifierChars(node.nodeId)) return fail(`유효하지 않은 노드 ID(${node.nodeId})가 포함되었습니다.`);
    if (!Number.isSafeInteger(node.revision) || node.revision < 1) return fail(`노드(${node.nodeId})의 개정 번호(revision)가 올바르지 않습니다.`);
    nodeMap.set(node.nodeId, node);
  }

  const rootNode = nodeMap.get(targetNodeId);
  if (!rootNode) return fail(`세계관 그래프에 대상 노드(${targetNodeId})가 존재하지 않습니다.`);
  if (proposal.beforeValue !== rootNode.currentValue) {
    return fail("제안된 이전 값(beforeValue)이 현재 정본 값(currentValue)과 일치하지 않아 시뮬레이션을 중단했습니다.", false, rootNode.revision);
  }

  const adjacency = new Map<string, CanonDependencyEdge[]>();
  for (const edge of graph.edges) {
    if (!isValidSeverityWeight(edge.severityWeight)) {
      return fail(`의존 간선(${edge.fromId}→${edge.toId})의 가중치는 1, 2, 3 중 하나여야 합니다.`, false, rootNode.revision);
    }
    const list = adjacency.get(edge.fromId) ?? [];
    list.push(edge);
    adjacency.set(edge.fromId, list);
  }

  const minDepth = new Map<string, number>([[rootNode.nodeId, 0]]);
  const maxWeightByNode = new Map<string, { weight: 1 | 2 | 3; relation: string }>();
  const queue: { readonly nodeId: string; readonly depth: number }[] = [{ nodeId: rootNode.nodeId, depth: 0 }];
  let truncated = false;

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    const outgoing = adjacency.get(current.nodeId) ?? [];
    for (const edge of outgoing) {
      const targetNode = nodeMap.get(edge.toId);
      if (!targetNode) continue;

      if (edge.toId !== rootNode.nodeId) {
        const existingWeight = maxWeightByNode.get(edge.toId);
        if (
          !existingWeight || edge.severityWeight > existingWeight.weight ||
          (edge.severityWeight === existingWeight.weight && compareCodeUnits(edge.relationLabelKo, existingWeight.relation) < 0)
        ) {
          maxWeightByNode.set(edge.toId, { weight: edge.severityWeight, relation: edge.relationLabelKo });
        }
      }

      if (!minDepth.has(edge.toId)) {
        const nextDepth = current.depth + 1;
        if (nextDepth > MAX_CANON_TRAVERSAL_DEPTH) {
          truncated = true;
          continue;
        }
        minDepth.set(edge.toId, nextDepth);
        queue.push({ nodeId: edge.toId, depth: nextDepth });
      }
    }
  }

  if (truncated) {
    return fail(`의존 그래프 탐색 깊이가 상한(${MAX_CANON_TRAVERSAL_DEPTH}단계)을 초과해 파급효과가 절단되었습니다. 그래프를 분해한 뒤 다시 점검하세요.`, true, rootNode.revision);
  }

  const reachableIds = new Set<string>(minDepth.keys());
  const detectedCycles = detectCyclesInReachableSubgraph(reachableIds, adjacency, rootNode.nodeId);

  const impactedItems: ImpactedCanonNodeItem[] = [];
  for (const [nodeId, depth] of minDepth.entries()) {
    if (nodeId === rootNode.nodeId) continue;
    const node = nodeMap.get(nodeId);
    const meta = maxWeightByNode.get(nodeId);
    if (!node || !meta) continue;
    impactedItems.push({
      nodeId: node.nodeId, label: node.label, domain: node.domain, referenceCode: node.referenceCode,
      hopDistance: depth, severityWeight: meta.weight, viaRelationKo: meta.relation,
    });
  }
  impactedItems.sort(
    (a, b) => a.hopDistance - b.hopDistance || b.severityWeight - a.severityWeight || compareCodeUnits(a.nodeId, b.nodeId),
  );

  const impactedCountByDomain: Record<CrossMediaDomain, number> = { ...emptyDomainCounts };
  let weightedSum = 0;
  for (const item of impactedItems) {
    impactedCountByDomain[item.domain] += 1;
    weightedSum += item.severityWeight * 12;
  }
  const externalDomains = (["novel", "webtoon", "game", "video"] as const).filter((d) => impactedCountByDomain[d] > 0).length;
  const impactScore = Math.min(100, weightedSum + externalDomains * 8 + detectedCycles.length * 10);
  const blastRadiusSeverity: BlastRadiusSeverity =
    impactScore >= 75 || externalDomains >= 3 ? "critical"
      : impactScore >= 45 || externalDomains >= 2 ? "high"
        : impactScore >= 20 ? "medium" : "low";

  const blastDigestHex = sha256Hex(serializeCanonicalFields([
    "canon-blast-v1", graph.workId, proposalId, targetNodeId, rootNode.revision,
    rootNode.currentValue, proposal.beforeValue, proposal.afterValue,
    impactedItems.map((i) => [i.nodeId, i.hopDistance, i.severityWeight]),
    detectedCycles,
  ]));

  const cycleNote = detectedCycles.length > 0 ? ` 순환 참조 ${detectedCycles.length}건이 완전 탐지·격리되었습니다.` : "";
  return {
    ok: true, truncated: false, errorKo: null, proposalId, targetNodeId, targetRevision: rootNode.revision,
    impactedItems, impactedCountByDomain, detectedCycles, blastRadiusSeverity, impactScore, blastDigestHex,
    warningSummaryKo: `[${rootNode.label}] 변경 시 ${externalDomains}개 매체 · 총 ${impactedItems.length}개 항목에 연쇄 영향이 발생합니다.${cycleNote} 창작자 명시 승인 토큰 없이는 정본 승격이 차단됩니다.`,
  };
}

function buildApprovalCanonical(token: Omit<CanonApprovalToken, "signatureHex">): string {
  return serializeCanonicalFields([
    "canon-approval-v1", token.tokenId, token.proposalId, token.targetNodeId, token.targetRevision,
    token.approverId, token.approverRole, token.approvedAtMs, token.expiresAtMs,
    token.blastDigestHex, token.afterValueDigestHex,
  ]);
}

/** 파급효과 다이제스트·개정 번호·변경값을 도메인 분리 키("canon-v1") HMAC으로 묶은 승인 토큰을 발급한다. */
export function issueCanonApprovalToken(params: {
  readonly tokenId: string; readonly proposal: CanonChangeProposal; readonly simulation: CanonBlastRadiusSimulation;
  readonly approverId: string; readonly approverRole: CanonApproverRole;
  readonly approvedAtMs: number; readonly ttlMs: number; readonly signingKey: string;
}): CanonApprovalToken {
  const canonKey = deriveDomainSigningKey(params.signingKey, "canon-v1");
  const tokenId = params.tokenId.trim();
  const approverId = params.approverId.trim();
  if (!tokenId || !approverId || hasUnsafeIdentifierChars(tokenId) || hasUnsafeIdentifierChars(approverId)) {
    throw new Error("승인 토큰 ID와 승인자 ID는 허용되지 않은 문자 없이 입력해야 합니다.");
  }
  if (!params.simulation.ok || params.simulation.truncated) {
    throw new Error("완전한 파급효과 시뮬레이션 결과 없이 승인 토큰을 발급할 수 없습니다.");
  }
  if (!Number.isSafeInteger(params.approvedAtMs) || !Number.isSafeInteger(params.ttlMs) || params.ttlMs <= 0) {
    throw new Error("승인 토큰 발급 시각과 유효 기간은 안전 정수여야 합니다.");
  }
  const base: Omit<CanonApprovalToken, "signatureHex"> = {
    tokenId, proposalId: params.proposal.proposalId.trim(), targetNodeId: params.proposal.targetNodeId.trim(),
    targetRevision: params.simulation.targetRevision, approverId, approverRole: params.approverRole,
    approvedAtMs: params.approvedAtMs, expiresAtMs: params.approvedAtMs + params.ttlMs,
    blastDigestHex: params.simulation.blastDigestHex, afterValueDigestHex: sha256Hex(params.proposal.afterValue),
  };
  return { ...base, signatureHex: hmacSha256Hex(canonKey, buildApprovalCanonical(base)) };
}

/** 창작자 승인 토큰·개정 번호·리플레이 방어(consumedTokenIds)를 검증해 정본으로 승격한다. */
export function promoteCanonChangeWithGate(params: {
  readonly graph: CanonWorldGraph; readonly proposal: CanonChangeProposal;
  readonly approvalToken: CanonApprovalToken | null; readonly signingKey: string;
  readonly nowMs: number; readonly consumedTokenIds?: ReadonlySet<string> | readonly string[];
}): CanonPromotionResult {
  const { graph, proposal, approvalToken, signingKey, nowMs } = params;
  const consumedSet = new Set<string>(params.consumedTokenIds ? [...params.consumedTokenIds] : []);
  const consumedList = [...consumedSet].sort(compareCodeUnits);
  const deny = (reasonCode: CanonPromotionFailureCode, messageKo: string): CanonPromotionResult => ({
    promoted: false, reasonCode, updatedGraph: graph, consumedTokenIds: consumedList, messageKo,
  });

  const simulation = simulateCanonBlastRadius(graph, proposal);
  if (!simulation.ok) return deny("BLAST_SIMULATION_FAILED", simulation.errorKo ?? "파급효과 시뮬레이션 실패");
  if (!approvalToken) return deny("MISSING_APPROVAL_TOKEN", "창작자 승인 토큰이 없어 세계관 정본 승격이 차단되었습니다.");
  if (!signingKey.trim()) return deny("INVALID_SIGNING_KEY", "승인 토큰 검증 키가 비어 있어 정본 승격을 중단했습니다.");
  if (consumedSet.has(approvalToken.tokenId)) {
    return deny("TOKEN_REPLAYED", `이미 소비된 승인 토큰(${approvalToken.tokenId})은 재사용할 수 없습니다.`);
  }
  if (approvalToken.approverRole !== "creator-owner") {
    return deny("UNAUTHORIZED_ROLE", "정본 승격은 원작자(creator-owner) 권한 승인 토큰으로만 허용됩니다.");
  }
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(approvalToken.approvedAtMs) || !Number.isSafeInteger(approvalToken.expiresAtMs)) {
    return deny("TOKEN_EXPIRED", "승인 시각 또는 검증 시각이 유효하지 않습니다.");
  }
  if (approvalToken.approvedAtMs > nowMs) {
    return deny("FUTURE_APPROVAL_TIMESTAMP", "미래 시각으로 발급된 승인 토큰은 사용할 수 없습니다.");
  }
  if (approvalToken.expiresAtMs <= approvalToken.approvedAtMs || nowMs > approvalToken.expiresAtMs) {
    return deny("TOKEN_EXPIRED", "만료된 승인 토큰입니다. 파급효과를 다시 확인한 뒤 승인 토큰을 재발급해 주세요.");
  }
  if (approvalToken.proposalId !== proposal.proposalId.trim() || approvalToken.targetNodeId !== proposal.targetNodeId.trim()) {
    return deny("PROPOSAL_MISMATCH", "승인 토큰의 제안 ID 또는 대상 노드가 현재 변경안과 일치하지 않습니다.");
  }
  if (approvalToken.targetRevision !== simulation.targetRevision) {
    return deny("REVISION_MISMATCH", "대상 정본 노드의 개정 번호가 승인 시점과 달라 정본 승격을 차단했습니다.");
  }
  if (
    !constantTimeEqual(approvalToken.blastDigestHex, simulation.blastDigestHex) ||
    !constantTimeEqual(approvalToken.afterValueDigestHex, sha256Hex(proposal.afterValue))
  ) {
    return deny("DIGEST_MISMATCH", "파급효과 다이제스트 또는 변경값이 승인 시점과 달라 정본 승격을 차단했습니다.");
  }

  const canonKey = deriveDomainSigningKey(signingKey, "canon-v1");
  const expectedSig = hmacSha256Hex(canonKey, buildApprovalCanonical(approvalToken));
  if (!constantTimeEqual(approvalToken.signatureHex, expectedSig)) {
    return deny("SIGNATURE_MISMATCH", "승인 토큰 서명이 유효하지 않아 정본 승격을 차단했습니다.");
  }

  let promotedNode: CanonEntityNode | null = null;
  const nextNodes = graph.nodes.map((node) => {
    if (node.nodeId !== proposal.targetNodeId.trim()) return node;
    promotedNode = { ...node, currentValue: proposal.afterValue, revision: node.revision + 1 };
    return promotedNode;
  });
  if (!promotedNode) return deny("BLAST_SIMULATION_FAILED", "대상 노드를 갱신할 수 없습니다.");

  const finalNode: CanonEntityNode = promotedNode;
  consumedSet.add(approvalToken.tokenId);
  const nextConsumed = [...consumedSet].sort(compareCodeUnits);
  const auditDigestHex = sha256Hex(serializeCanonicalFields([
    "canon-promote-v1", graph.workId, proposal.proposalId.trim(),
    approvalToken.tokenId, finalNode.revision, simulation.blastDigestHex, nowMs,
  ]));
  return {
    promoted: true, updatedGraph: { ...graph, nodes: nextNodes }, promotedNode: finalNode,
    consumedTokenIds: nextConsumed, auditDigestHex,
    messageKo: `창작자 승인 검증을 통과해 [${finalNode.label}] 정본(개정 ${finalNode.revision})으로 승격했습니다.`,
  };
}

/** UI 미리보기와 테스트용 기본 서사 비트 + 크로스미디어 세계관 샘플을 생성한다. */
export function createSampleStoryAndCanonState(): {
  readonly episodeTitle: string; readonly privacyPolicy: ManuscriptPrivacyPolicy;
  readonly beats: readonly StoryBeatItem[]; readonly graph: CanonWorldGraph; readonly proposal: CanonChangeProposal;
} {
  return {
    episodeTitle: "제14화 · 봉인된 서고의 문",
    privacyPolicy: { storageScope: "device-local-only", localOnlyNoTrain: true, externalTrainingOptIn: false, telemetryPayloadExport: false },
    beats: [
      { beatId: "BEAT-01", act: "hook", title: "사라진 은빛 책갈피", questionAnswer: "첫 3컷에서 금서 열람대 위 봉인 인장이 이미 깨진 채 흔들린다.", tensionScore: 68, twistIntensity: 55, clicheTags: ["수상한 편지"], estimatedPanels: 10 },
      { beatId: "BEAT-02", act: "setup", title: "서고 관리인의 규칙 설명", questionAnswer: "자정 전까지 금서를 되찾지 못하면 도서관 전체 기억이 소거된다.", tensionScore: 46, twistIntensity: 38, clicheTags: ["기억상실", "우연한 엿듣기"], estimatedPanels: 14 },
      { beatId: "BEAT-03", act: "conflict", title: "지하 회랑의 이중 잠금", questionAnswer: "동료 도윤이 사실 감찰국 소속이었다는 의심이 터진다.", tensionScore: 79, twistIntensity: 62, clicheTags: ["기억상실"], estimatedPanels: 16 },
      { beatId: "BEAT-04", act: "twist", title: "서고 주인의 진짜 신분", questionAnswer: "봉인을 푼 인물은 침입자가 아니라 10년 전 실종된 주인공의 스승이었다.", tensionScore: 91, twistIntensity: 88, clicheTags: [], estimatedPanels: 12 },
      { beatId: "BEAT-05", act: "cliffhanger", title: "역방향으로 열리는 시계탑", questionAnswer: "스승이 건넨 마지막 페이지에 주인공의 이름이 지워지는 순간 컷이 닫힌다.", tensionScore: 94, twistIntensity: 84, clicheTags: [], estimatedPanels: 8 },
    ],
    graph: {
      workId: "IP-SILVER-ARCHIVE-01",
      nodes: [
        { nodeId: "CANON-RULE-ARCHIVE-COST", label: "은빛 서고 마력 대가 규칙", domain: "canon-rule", referenceCode: "RULE-03", summary: "금서 열람 시 가장 최근 기억 1일이 담보로 잡힌다.", currentValue: "열람 1회당 최근 기억 1일 담보", revision: 1 },
        { nodeId: "NOVEL-CH07-SCENE2", label: "소설 7장 · 서고 계약서 조항", domain: "novel", referenceCode: "NOVEL-CH07-P112", summary: "주인공이 1일치 기억을 담보로 금서 열람에 서명하는 장면", currentValue: "최근 기억 1일 담보 서명", revision: 1 },
        { nodeId: "WEBTOON-EP14-CUT28", label: "웹툰 14화 28컷 · 모래시계 대사", domain: "webtoon", referenceCode: "EP14-CUT28", summary: "하루치 기억 모래알이 유리병으로 빠져나가는 핵심 대사", currentValue: "오늘 하루의 기억을 맡길게", revision: 1 },
        { nodeId: "GAME-QUEST-09", label: "게임 9번 퀘스트 · 기억 담보 게이지", domain: "game", referenceCode: "QUEST-09-HUD", summary: "서고 스킬 발동 시 1일 기억 토큰을 소모하는 UI 규칙", currentValue: "스킬 1회당 기억 토큰 1개 차감", revision: 1 },
        { nodeId: "VIDEO-TEASER-SHOT12", label: "티저 영상 12번 샷 · 내레이션 카피", domain: "video", referenceCode: "TEASER-S12", summary: "하루의 기억으로 진실을 산다는 메인 카피 음성", currentValue: "하루의 기억으로 진실을 사다", revision: 1 },
      ],
      edges: [
        { fromId: "CANON-RULE-ARCHIVE-COST", toId: "NOVEL-CH07-SCENE2", relationLabelKo: "핵심 규칙 직접 서술", severityWeight: 3 },
        { fromId: "CANON-RULE-ARCHIVE-COST", toId: "WEBTOON-EP14-CUT28", relationLabelKo: "컷 대사·시각 연출 의존", severityWeight: 3 },
        { fromId: "NOVEL-CH07-SCENE2", toId: "GAME-QUEST-09", relationLabelKo: "스킬 자원 시스템 파생", severityWeight: 2 },
        { fromId: "WEBTOON-EP14-CUT28", toId: "VIDEO-TEASER-SHOT12", relationLabelKo: "티저 대표 카피 인용", severityWeight: 2 },
      ],
    },
    proposal: {
      proposalId: "PROP-CANON-201", targetNodeId: "CANON-RULE-ARCHIVE-COST", fieldLabelKo: "금서 열람 대가 규칙",
      beforeValue: "열람 1회당 최근 기억 1일 담보", afterValue: "열람 1회당 가장 소중한 감정 기억 1건 영구 봉인",
      proposerName: "공동 각색 팀", rationaleKo: "시즌 후반 감정선 몰입도와 반전 대가를 높이기 위한 세계관 상향 조정",
    },
  };
}
