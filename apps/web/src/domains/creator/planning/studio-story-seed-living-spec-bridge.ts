/**
 * Fresh Ideas v3 패킷·시드 ↔ Story Living Spec 제안 큐 & Plotr 대본·컷 아틀리에 양방향 직결 브리지.
 *
 * - 순수 도메인 변환 + 기존 Plotr 기기 저장소(`savePlotrDocument`) 위임 모듈.
 * - `studio-browser-kv-authority-boundary.test.ts` 규약을 100% 준수한다(직접 localStorage 쓰기 0건).
 */

import type { CoreLensId, ExtendedLensId } from "../editorial-remix/contracts";
import type { EpisodeTelemetryCutLike, EpisodeTelemetrySourceInput } from "../editorial-remix/pacing/episode-cut-telemetry";
import type { BlindSpotAxisId, FreshIdeasReviewFeedbackSignal } from "../editorial-remix/lenses/orthogonal-lenses";
import type { FreshIdeasStorySeedPayload } from "../editorial-remix/storyboard/story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { loadPlotrDocumentSync, savePlotrDocument } from "./story-beats/story-beat-device-store";
import { extractConsistencyAssetsFromScript } from "./story-beats/story-beat-genre-templates";
import { batchToggleCutBubbles, parseScriptToPlotrCuts } from "./story-beats/story-beat-script-cut-engine";
import type { PlotrDocumentState, PlotrOutputFormat } from "./story-beats/story-beat-types";
import {
  STORY_REVIEW_PERSPECTIVE_LABELS_KO,
  createEmptyCutReadinessSlots,
  createStoryNodeId,
  enqueuePendingAiProposal,
  formatStoryNodeKey,
  type CreateAiProposalInput,
  type ProposalEvidenceCitation,
  type ReviewPerspective,
  type StoryLivingNode,
  type StoryLivingSpecState,
  type StoryNodeEdge,
  type StoryReviewFinding,
  type StoryRightsAssetTag,
} from "./studio-story-living-spec-store";

export interface FreshIdeasLivingSpecProposalBatch {
  readonly batchId: string;
  readonly sourceKind: "storyboard-packet" | "story-seed";
  readonly summaryKo: string;
  readonly proposals: readonly CreateAiProposalInput[];
}

export interface BuildFreshIdeasBridgeOptions {
  readonly episodeNumber?: number;
  readonly locationNameKo?: string;
  readonly actorNames?: readonly string[];
  readonly createdAt?: string;
}

function pad2(num: number): string {
  return String(Math.max(1, Math.floor(num))).padStart(2, "0");
}

function sanitizeIdFragment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 48) || "seed";
}

function buildRightsAndCitations(
  urls: readonly string[],
  fallbackSourceId: string,
  quote: string,
): {
  readonly rightsAssets: readonly StoryRightsAssetTag[] | undefined;
  readonly evidenceCitations: readonly ProposalEvidenceCitation[];
} {
  const cleanQuote = quote.trim() || "아이디어 리믹스 콘티 초안";
  if (urls.length === 0) {
    return {
      rightsAssets: undefined,
      evidenceCitations: Object.freeze([{ sourceDocId: fallbackSourceId, quote: cleanQuote }]),
    };
  }
  return {
    rightsAssets: Object.freeze(
      urls.map(
        (url, idx): StoryRightsAssetTag => ({
          id: `fresh-ideas-url-${idx + 1}`,
          name: `참고 출처 ${idx + 1}`,
          license: "reference-only",
          sourceRef: url,
        }),
      ),
    ),
    evidenceCitations: Object.freeze(
      urls.map((url) => ({ sourceDocId: url, quote: cleanQuote })),
    ),
  };
}

/**
 * Fresh Ideas 3·4컷 콘티 초안 패킷을 Story Living Spec 승인 대기 제안 배치(회차 1건 + 컷 N건)로 변환한다.
 */
export function buildLivingSpecProposalsFromStoryboardPacket(
  packet: FreshIdeasThreeCutStoryboardPacket,
  options?: BuildFreshIdeasBridgeOptions,
): FreshIdeasLivingSpecProposalBatch {
  const episodeNumber = options?.episodeNumber ?? packet.telemetry.episodeNumber ?? 1;
  const epCode = `EP-${pad2(episodeNumber)}`;
  const epNodeId = createStoryNodeId("EP", epCode);
  const epKey = formatStoryNodeKey(epNodeId);
  const defaultLocation = options?.locationNameKo?.trim() || "주요 배경";
  const defaultActors =
    options?.actorNames && options.actorNames.length > 0 ? options.actorNames : ["주인공"];
  const { rightsAssets, evidenceCitations } = buildRightsAndCitations(
    packet.preservedUrls,
    `fresh-ideas:${packet.packetId}`,
    packet.summaryKo,
  );

  const epProposal: CreateAiProposalInput = Object.freeze({
    id: `prop-fi-sb-${packet.packetId}-ep`,
    targetEntityId: epKey,
    op: "update",
    source: "cross_doc_sync",
    title: `${epCode} 콘티 시드 동기화 (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
    rationale: `${packet.generationModeLabelKo} 기준으로 도출한 ${packet.cuts.length}컷 호흡과 원고 실측 근거(${packet.telemetryBasisKo})를 회차 명세에 연결해요.`,
    proposedSnapshot: Object.freeze({
      id: epNodeId,
      title: `${episodeNumber}화: ${packet.sourceTitleKo} (${packet.v3LensAngleKo})`,
      summary: [
        `연출 관점: ${packet.lensIndexTag} · ${packet.lensLabelKo}`,
        `실측 근거: ${packet.telemetryBasisKo}`,
        `컷 흐름: ${packet.cuts.map((c) => `${c.cutNumber}컷(${c.cameraShotCode}) ${c.beatRoleKo}`).join(" → ")}`,
      ].join("\n"),
      dialogueLines: Object.freeze(packet.cuts.map((c) => c.dialogueDraftKo)),
      rightsAssets,
    }),
    evidenceCitations,
    createdAt: options?.createdAt,
  });

  const cutProposals = packet.cuts.map((cut): CreateAiProposalInput => {
    const cutCode = `${epCode}-C${pad2(cut.cutNumber)}`;
    const cutNodeId = createStoryNodeId("CUT", cutCode);
    const cutKey = formatStoryNodeKey(cutNodeId);
    const actors = cut.speakerKo ? [cut.speakerKo] : defaultActors;
    return Object.freeze({
      id: `prop-fi-sb-${packet.packetId}-c${cut.cutNumber}`,
      targetEntityId: cutKey,
      op: "update",
      source: "cross_doc_sync",
      title: `${cutCode} · ${cut.beatRoleKo} (${cut.cameraShotCode})`,
      rationale: `${packet.v3LensAngleKo} 관점의 구도·조명·모바일 적정 대사(${cut.dialogueCharacterCount}자)를 컷 준비도 슬롯에 채워요.`,
      proposedSnapshot: Object.freeze({
        id: cutNodeId,
        title: `${cut.cutNumber}컷 · ${cut.beatRoleKo}`,
        summary: `${cut.actionDirectionKo} (${cut.compositionKo})`,
        parentKey: epKey,
        order: cut.cutNumber,
        dialogueLines: Object.freeze([cut.dialogueDraftKo]),
        rightsAssets,
        cutSlots: createEmptyCutReadinessSlots({
          location: defaultLocation,
          timeLighting: cut.lightingHintKo,
          actors,
          emotionalBeat: cut.beatRoleKo,
          cameraAngleLens: `${cut.cameraShotCode} · ${cut.compositionKo}`,
          keyAction: cut.actionDirectionKo,
          keyDialogue: cut.dialogueDraftKo,
          propsAndContinuity: cut.bg3dGuidanceKo,
        }),
      }),
      evidenceCitations,
      createdAt: options?.createdAt,
    });
  });

  return Object.freeze({
    batchId: `batch-sb-${packet.packetId}-ep${episodeNumber}`,
    sourceKind: "storyboard-packet",
    summaryKo: `${episodeNumber}화 리빙 스펙 제안 큐에 회차 명세 1건 + 콘티 컷 ${cutProposals.length}건을 등록했어요.`,
    proposals: Object.freeze([epProposal, ...cutProposals]),
  });
}

/**
 * Mode C 스토리 컷 시드 페이로드를 Story Living Spec 승인 대기 제안 배치로 변환한다.
 */
export function buildLivingSpecProposalsFromStorySeed(
  payload: FreshIdeasStorySeedPayload,
  options?: BuildFreshIdeasBridgeOptions,
): FreshIdeasLivingSpecProposalBatch {
  const episodeNumber = options?.episodeNumber ?? 1;
  const epCode = `EP-${pad2(episodeNumber)}`;
  const epNodeId = createStoryNodeId("EP", epCode);
  const epKey = formatStoryNodeKey(epNodeId);
  const defaultLocation = options?.locationNameKo?.trim() || "주요 배경";
  const defaultActors =
    options?.actorNames && options.actorNames.length > 0 ? options.actorNames : ["주인공"];
  const seedSlug = sanitizeIdFragment(`${payload.lensId}-${payload.sourceTitle}-${epCode}`);
  const { rightsAssets, evidenceCitations } = buildRightsAndCitations(
    payload.cutSeed.preservedUrls,
    `fresh-ideas:seed:${seedSlug}`,
    payload.livingSpecSeed.goalKo,
  );

  const epProposal: CreateAiProposalInput = Object.freeze({
    ...payload.livingSpecSeed.proposalInput,
    id: `prop-fi-seed-${seedSlug}-ep`,
    targetEntityId: epKey,
    proposedSnapshot: Object.freeze({
      ...payload.livingSpecSeed.nodeSnapshot,
      id: epNodeId,
      rightsAssets,
    }),
    evidenceCitations,
    createdAt: options?.createdAt,
  });

  const cutProposals = payload.cutSeed.cuts.map((cut): CreateAiProposalInput => {
    const cutCode = `${epCode}-C${pad2(cut.cutNumber)}`;
    const cutNodeId = createStoryNodeId("CUT", cutCode);
    const cutKey = formatStoryNodeKey(cutNodeId);
    const actors = cut.speakerKo ? [cut.speakerKo] : defaultActors;
    return Object.freeze({
      id: `prop-fi-seed-${seedSlug}-c${cut.cutNumber}`,
      targetEntityId: cutKey,
      op: "update",
      source: "cross_doc_sync",
      title: `${cutCode} · ${cut.beatLabelKo}`,
      rationale: `${payload.lensLabelKo} 스토리 시드의 ${cut.cutNumber}번째 장면 연출과 대사를 컷 명세에 반영해요.`,
      proposedSnapshot: Object.freeze({
        id: cutNodeId,
        title: `컷 ${cut.cutNumber} · ${cut.beatLabelKo}`,
        summary: cut.actionLineKo,
        parentKey: epKey,
        order: cut.cutNumber,
        dialogueLines: Object.freeze([cut.dialogueLineKo]),
        rightsAssets,
        cutSlots: createEmptyCutReadinessSlots({
          location: defaultLocation,
          actors,
          emotionalBeat: cut.beatLabelKo,
          cameraAngleLens: cut.directionNoteKo,
          keyAction: cut.actionLineKo,
          keyDialogue: cut.dialogueLineKo,
        }),
      }),
      evidenceCitations,
      createdAt: options?.createdAt,
    });
  });

  return Object.freeze({
    batchId: `batch-seed-${seedSlug}`,
    sourceKind: "story-seed",
    summaryKo: `${episodeNumber}화 리빙 스펙 제안 큐에 스토리 시드 회차 1건 + 컷 ${cutProposals.length}건을 등록했어요.`,
    proposals: Object.freeze([epProposal, ...cutProposals]),
  });
}

/**
 * 제안 배치를 StoryLivingSpecState에 멱등(idempotent) 등록하며, 기존 노드 유무에 따라 `update`/`create`를 자동 결정한다.
 */
export function enqueueFreshIdeasBatchIntoLivingSpecState(
  state: StoryLivingSpecState,
  batch: FreshIdeasLivingSpecProposalBatch,
  now = "2026-11-20T00:00:00.000Z",
): {
  readonly state: StoryLivingSpecState;
  readonly addedCount: number;
  readonly skippedCount: number;
} {
  const existingProposalIds = new Set(state.proposals.map((p) => p.id));
  const existingNodeKeys = new Set(state.nodes.map((n) => n.key));
  let nextState = state;
  let addedCount = 0;
  let skippedCount = 0;

  for (const rawProposal of batch.proposals) {
    if (rawProposal.id && existingProposalIds.has(rawProposal.id)) {
      skippedCount += 1;
      continue;
    }
    const resolvedOp = existingNodeKeys.has(rawProposal.targetEntityId) ? "update" : "create";
    nextState = enqueuePendingAiProposal(nextState, {
      ...rawProposal,
      op: resolvedOp,
      createdAt: rawProposal.createdAt ?? now,
    });
    if (rawProposal.id) existingProposalIds.add(rawProposal.id);
    addedCount += 1;
  }

  return { state: nextState, addedCount, skippedCount };
}

/**
 * 제안 승인으로 새로 생성된 컷·회차 노드에 부모(`parentKey`) 간선이 누락되지 않도록 자동 보강한다.
 */
export function ensureParentEdgesForStoryNodes(state: StoryLivingSpecState): StoryLivingSpecState {
  const nodeKeySet = new Set(state.nodes.map((n) => n.key));
  const parentEdgeSet = new Set(
    state.edges
      .filter((edge) => edge.relation === "parent")
      .map((edge) => `${edge.fromKey}->${edge.toKey}`),
  );
  const missingEdges: StoryNodeEdge[] = [];

  for (const node of state.nodes) {
    if (!node.parentKey || !nodeKeySet.has(node.parentKey)) continue;
    const pairKey = `${node.parentKey}->${node.key}`;
    if (parentEdgeSet.has(pairKey)) continue;
    parentEdgeSet.add(pairKey);
    missingEdges.push({
      id: `edge-auto-${sanitizeIdFragment(node.parentKey)}-${sanitizeIdFragment(node.key)}`,
      fromKey: node.parentKey,
      toKey: node.key,
      relation: "parent",
    });
  }

  if (missingEdges.length === 0) return state;
  return {
    ...state,
    edges: [...state.edges, ...missingEdges],
  };
}

/**
 * Fresh Ideas `[컷 N - 메타]` 대본을 Plotr 대본 분해기(`MARKER_LINE_RE`, `DIALOGUE_LINE_RE`) 표준 형식으로 정규화한다.
 */
export function normalizeFreshIdeasScriptForPlotr(scriptText: string): string {
  return scriptText
    .split(/\r?\n/u)
    .map((rawLine) => {
      const line = rawLine.trim();
      if (!line) return "";
      const headerMatch = /^\[\s*컷\s*(\d+)\s*-\s*([^\]]+)\]$/u.exec(line);
      if (headerMatch) {
        return `[컷 ${headerMatch[1]}] ${headerMatch[2]!.trim()}`;
      }
      const narrationMatch = /^나레이션\s*:\s*(.+)$/u.exec(line);
      if (narrationMatch) {
        return `주인공: (나레이션) ${narrationMatch[1]!.trim()}`;
      }
      const thoughtMatch = /^([가-힣A-Za-z0-9\s]{1,12})\(생각\)\s*:\s*(.+)$/u.exec(line);
      if (thoughtMatch) {
        return `${thoughtMatch[1]!.trim()}: (독백) ${thoughtMatch[2]!.trim()}`;
      }
      const shoutMatch = /^([가-힣A-Za-z0-9\s]{1,12})\(외침\)\s*:\s*(.+)$/u.exec(line);
      if (shoutMatch) {
        return `${shoutMatch[1]!.trim()}: ${shoutMatch[2]!.trim()}`;
      }
      const sfxMatch = /^효과음\s*:\s*(.+)$/u.exec(line);
      if (sfxMatch) {
        return `[효과음] ${sfxMatch[1]!.trim()}`;
      }
      return line;
    })
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

export function buildPlotrDocumentFromFreshIdeas(params: {
  readonly baseDocument: PlotrDocumentState;
  readonly episodeId?: string;
  readonly packet?: FreshIdeasThreeCutStoryboardPacket;
  readonly seedPayload?: FreshIdeasStorySeedPayload;
}): PlotrDocumentState {
  const { baseDocument, episodeId = "ep-1", packet, seedPayload } = params;
  const rawSourceScript = packet?.scriptText ?? seedPayload?.cutSeed.scriptText ?? "";
  const normalizedScript = normalizeFreshIdeasScriptForPlotr(rawSourceScript);
  const targetCutCount = packet?.cutCountOption ?? seedPayload?.cutSeed.cuts.length ?? 3;
  const format: PlotrOutputFormat =
    targetCutCount === 4
      ? "cuttoon"
      : baseDocument.format === "cuttoon"
        ? "webtoon"
        : baseDocument.format;
  const titleKo = packet
    ? `${packet.sourceTitleKo} · ${packet.v3LensAngleKo} ${packet.cutCountOption}컷`
    : seedPayload
      ? `${seedPayload.sourceTitle} · ${seedPayload.lensLabelKo}`
      : baseDocument.title;
  const loglineKo = packet
    ? packet.cuts[0]?.dialogueDraftKo ?? baseDocument.helper.logline
    : seedPayload?.livingSpecSeed.goalKo ?? baseDocument.helper.logline;

  const assets = extractConsistencyAssetsFromScript(normalizedScript, baseDocument.assets);
  const parsedCuts = parseScriptToPlotrCuts({
    script: normalizedScript,
    format,
    inputMode: "script",
    worldSettingNote: baseDocument.helper.worldSettingNote,
    assets,
    panelBorderEnabled: baseDocument.panelBorderEnabled,
    panelBorderWidthPx: baseDocument.panelBorderWidthPx,
  });
  const cutsWithBubbles = batchToggleCutBubbles(parsedCuts, true);
  const scenes = cutsWithBubbles.map((cut, idx) => ({
    id: `scene-fi-${idx + 1}`,
    episodeId,
    title: `${cut.sceneTitle} · ${cut.emotionBeat}`,
    body: [
      cut.actionSummary,
      ...cut.dialogues.map((d) =>
        d.kind === "narration" ? `(나레이션) ${d.text}` : `${d.speaker}: "${d.text}"`,
      ),
    ].join("\n"),
    cutNotes: cut.cameraShot,
    orderIndex: idx,
  }));

  return Object.freeze({
    ...baseDocument,
    title: titleKo,
    format,
    inputMode: "script",
    helper: {
      ...baseDocument.helper,
      logline: loglineKo,
    },
    rawScript: normalizedScript,
    assets,
    cuts: cutsWithBubbles,
    scenes: Object.freeze(scenes),
  });
}

export async function applyFreshIdeasToPlotrAtelier(params: {
  readonly projectId: string;
  readonly episodeId?: string;
  readonly packet?: FreshIdeasThreeCutStoryboardPacket;
  readonly seedPayload?: FreshIdeasStorySeedPayload;
}): Promise<PlotrDocumentState> {
  const baseDocument = loadPlotrDocumentSync(params.projectId);
  const nextDoc = buildPlotrDocumentFromFreshIdeas({
    baseDocument,
    episodeId: params.episodeId,
    packet: params.packet,
    seedPayload: params.seedPayload,
  });
  const saved = await savePlotrDocument(nextDoc);
  return saved.document;
}

const INITIAL_LIVING_SPEC_SEED_ISO = "2026-11-20T09:00:00.000Z";

const PERSPECTIVE_TO_FRESH_IDEAS_MAP: Readonly<
  Record<
    ReviewPerspective,
    {
      readonly axis: BlindSpotAxisId;
      readonly axisLabelKo: string;
      readonly coreLensId: CoreLensId;
      readonly extendedLensId: ExtendedLensId;
    }
  >
> = Object.freeze({
  rights_bom: { axis: "legal-ip-risk", axisLabelKo: "저작권·권리 정합성", coreLensId: "what-they-missed", extendedLensId: "workflow-stack" },
  continuity_lore: { axis: "maintenance-debt", axisLabelKo: "유지보수 부채", coreLensId: "what-they-missed", extendedLensId: "failure-autopsy" },
  dialogue_readability: { axis: "local-market-asymmetry", axisLabelKo: "국내 시장 비대칭", coreLensId: "practical-playbook", extendedLensId: "myth-vs-reality" },
  visual_directing: { axis: "hidden-cost", axisLabelKo: "숨은 전환 비용", coreLensId: "contrarian-take", extendedLensId: "cross-domain-analogy" },
  narrative_pacing: { axis: "org-politics", axisLabelKo: "조직 권한·검수 병목", coreLensId: "personal-story-hook", extendedLensId: "failure-autopsy" },
  content_rating: { axis: "legal-ip-risk", axisLabelKo: "저작권·권리 정합성", coreLensId: "contrarian-take", extendedLensId: "uncomfortable-tradeoff" },
});

function isLivingSpecActivelyEdited(state: StoryLivingSpecState): boolean {
  return state.workLog.some(
    (entry) =>
      entry.action === "proposal_approved" ||
      entry.action === "proposal_edited_approved" ||
      entry.action === "slot_updated" ||
      entry.action === "drift_synced",
  );
}

function isReviewFeedbackActive(state: StoryLivingSpecState): boolean {
  if (isLivingSpecActivelyEdited(state)) return true;
  if (state.workLog.some((entry) => entry.action === "review_triaged")) return true;
  return Boolean(
    state.lastReviewReport && state.lastReviewReport.evaluatedAt !== INITIAL_LIVING_SPEC_SEED_ISO,
  );
}

function severityWeight(finding: StoryReviewFinding): number {
  return finding.severity === "critical" ? 30 : finding.severity === "warning" ? 18 : 8;
}

/**
 * Story Living Spec 6관점 증분 검수 결과(`open` 항목)를 Fresh Ideas 사각지대 축(`BlindSpotAxisId`)과 권장 렌즈 신호로 역변환한다.
 */
export function deriveReviewFeedbackForFreshIdeas(params: {
  readonly livingSpecState?: StoryLivingSpecState | null;
  readonly episodeNumber?: number;
}): FreshIdeasReviewFeedbackSignal | null {
  const { livingSpecState, episodeNumber = 1 } = params;
  if (!livingSpecState || !isReviewFeedbackActive(livingSpecState)) return null;

  const epPrefix = `EP-${pad2(episodeNumber)}`;
  const openFindings = livingSpecState.reviewFindings.filter((item) => item.status === "open");
  if (openFindings.length === 0) return null;

  const episodeScoped = openFindings.filter(
    (item) => item.targetNodeKey === `EP:${epPrefix}` || item.targetNodeKey.startsWith(`CUT:${epPrefix}-`),
  );
  const relevant = episodeScoped.length > 0 ? episodeScoped : openFindings;

  const scoreByPerspective = new Map<ReviewPerspective, number>();
  for (const item of relevant) {
    scoreByPerspective.set(
      item.perspective,
      (scoreByPerspective.get(item.perspective) ?? 0) + severityWeight(item),
    );
  }

  const sortedPerspectives = [...scoreByPerspective.entries()].sort((a, b) => b[1] - a[1]);
  const dominantPerspective = sortedPerspectives[0]?.[0] ?? relevant[0]!.perspective;
  const mapped = PERSPECTIVE_TO_FRESH_IDEAS_MAP[dominantPerspective];
  const dominantLabelKo = STORY_REVIEW_PERSPECTIVE_LABELS_KO[dominantPerspective];
  const criticalCount = relevant.filter((item) => item.severity === "critical").length;

  const rankedFindings = [...relevant].sort((a, b) => severityWeight(b) - severityWeight(a));
  const findingDigestLinesKo = Object.freeze(
    rankedFindings.slice(0, 3).map((item) => `[${STORY_REVIEW_PERSPECTIVE_LABELS_KO[item.perspective]}] ${item.title}`),
  );
  const feedbackId = `rvfb-${epPrefix}-${dominantPerspective}-${relevant.length}-${criticalCount}`;

  return Object.freeze({
    feedbackId,
    openFindingCount: relevant.length,
    criticalCount,
    dominantPerspectiveLabelKo: dominantLabelKo,
    recommendedBlindSpotAxis: mapped.axis,
    recommendedCoreLensId: mapped.coreLensId,
    recommendedExtendedLensId: mapped.extendedLensId,
    summaryBadgeKo: `6관점 검수 역피드백 · ${dominantLabelKo} 보완 → ${mapped.axisLabelKo} 사각지대 초점`,
    findingDigestLinesKo,
  });
}

function mapLivingSpecCutNodeToTelemetry(
  node: StoryLivingNode,
  cutNumber: number,
): EpisodeTelemetryCutLike {
  const dialogueTexts =
    node.dialogueLines && node.dialogueLines.length > 0
      ? node.dialogueLines
      : node.cutSlots?.keyDialogue?.trim()
        ? [node.cutSlots.keyDialogue.trim()]
        : [];
  const combinedHint = `${node.summary} ${node.cutSlots?.propsAndContinuity ?? ""} ${node.cutSlots?.cameraAngleLens ?? ""}`;
  const hasBg3d = /3D|입체|투시|원경/iu.test(combinedHint) && !/3D 배경 0%/u.test(combinedHint);
  return Object.freeze({
    id: node.key,
    cutNumber,
    dialogueTexts,
    hasBg3d,
    isSilentAction: dialogueTexts.length === 0,
    hasVisualAction: Boolean(node.summary.trim() || node.cutSlots?.keyAction?.trim()),
  });
}

/**
 * Plotr 대본·컷 아틀리에 및 승인된 Story Living Spec 컷 노드·6관점 검수에서 실시간 원고 텔레메트리와 사각지대 역피드백을 도출한다.
 */
export function deriveEpisodeTelemetryFromPlanningSurfaces(params: {
  readonly episodeTitleKo: string;
  readonly episodeNumber: number;
  readonly plotrDocument?: PlotrDocumentState | null;
  readonly livingSpecState?: StoryLivingSpecState | null;
}): {
  readonly telemetrySource: EpisodeTelemetrySourceInput;
  readonly cutSummaryLinesKo: readonly string[];
  readonly activeBindingSource: "plotr-atelier" | "living-spec" | "empty";
  readonly activeCutCount: number;
  readonly reviewFeedback: FreshIdeasReviewFeedbackSignal | null;
} {
  const { episodeTitleKo, episodeNumber, plotrDocument, livingSpecState } = params;
  const reviewFeedback = deriveReviewFeedbackForFreshIdeas({ livingSpecState, episodeNumber });

  if (plotrDocument && plotrDocument.cuts.length > 0) {
    const cuts: readonly EpisodeTelemetryCutLike[] = plotrDocument.cuts.map((cut, idx) => {
      const dialogueTexts = cut.dialogues.map((d) => d.text).filter((t) => t.trim().length > 0);
      const hasBg3d =
        plotrDocument.artStyle.presetId === "anime-3d" ||
        /3D|입체|투시|원경\s*풀샷|와이드\s*풀샷/iu.test(`${cut.cameraShot} ${cut.actionSummary}`);
      return Object.freeze({
        id: cut.id,
        cutNumber: idx + 1,
        dialogueTexts,
        hasBg3d,
        isSilentAction: dialogueTexts.length === 0,
        hasVisualAction: Boolean(cut.actionSummary.trim()),
      });
    });
    const cutSummaryLinesKo = plotrDocument.cuts
      .slice(0, 6)
      .map(
        (cut, idx) =>
          `${idx + 1}컷(${cut.cameraShot}): ${cut.dialogues[0]?.text ?? cut.actionSummary.slice(0, 42)}`,
      );
    return {
      telemetrySource: Object.freeze({ episodeTitleKo, episodeNumber, cuts }),
      cutSummaryLinesKo: Object.freeze(cutSummaryLinesKo),
      activeBindingSource: "plotr-atelier",
      activeCutCount: cuts.length,
      reviewFeedback,
    };
  }

  if (livingSpecState && isLivingSpecActivelyEdited(livingSpecState)) {
    const epPrefix = `EP-${pad2(episodeNumber)}`;
    const epKey = `EP:${epPrefix}`;
    const matchingCuts = livingSpecState.nodes
      .filter(
        (node) =>
          node.id.prefix === "CUT" &&
          (node.parentKey === epKey || node.id.code.startsWith(`${epPrefix}-`)),
      )
      .sort((a, b) => a.order - b.order);

    if (matchingCuts.length > 0) {
      const cuts = matchingCuts.map((node, idx) => mapLivingSpecCutNodeToTelemetry(node, idx + 1));
      const cutSummaryLinesKo = matchingCuts
        .slice(0, 6)
        .map(
          (node, idx) =>
            `${idx + 1}컷(${node.title}): ${node.cutSlots?.keyDialogue?.trim() || node.summary.slice(0, 42)}`,
        );
      return {
        telemetrySource: Object.freeze({ episodeTitleKo, episodeNumber, cuts }),
        cutSummaryLinesKo: Object.freeze(cutSummaryLinesKo),
        activeBindingSource: "living-spec",
        activeCutCount: cuts.length,
        reviewFeedback,
      };
    }
  }

  return {
    telemetrySource: Object.freeze({ episodeTitleKo, episodeNumber, pages: Object.freeze([]) }),
    cutSummaryLinesKo: Object.freeze([]),
    activeBindingSource: "empty",
    activeCutCount: 0,
    reviewFeedback,
  };
}
