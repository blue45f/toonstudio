/**
 * 미스터리·스릴러 공정 추리(Fair-Play Mystery: 단서 Clue → 추론 Inference → 연막 오도 Red-Herring → 진상 Reveal) 감사기 ·
 * 선택 카드 공정 단서·연막 태그 합성기 및 추리 개연성 검증 리포트(`.fairplay.md`) 컴파일러.
 *
 * - 선할당 `Uint8Array(V * V)` 방향 도달성(Transitive Closure) 행렬 위에서
 *   사전 단서(`clue`) 없이 돌출하는 급발진 진상 폭로(`unearnedRevealNodeIds`)와
 *   연막(`red-herring`) 부재로 인해 범인·반전이 너무 쉽게 읽히는 단선 추리를 진단한다.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";

export type FairPlayRole = "clue" | "red-herring" | "reveal" | "narrative";

export interface MysteryFairPlayAudit {
  readonly clueNodeIds: readonly string[];
  readonly redHerringNodeIds: readonly string[];
  readonly revealNodeIds: readonly string[];
  readonly unearnedRevealNodeIds: readonly string[];
  readonly fairPlayScore: number;
  readonly isFairPlayBalanced: boolean;
  readonly summaryKo: string;
}

function classifyFairPlayRole(node: SpatialBoardNode): FairPlayRole {
  const joined = `${node.titleKo} ${node.bodyKo} ${node.tags.join(" ")}`;
  if (/진상|진범|폭로|흑막\s*정체|최종\s*반전|진실\s*공개/u.test(joined)) {
    return "reveal";
  }
  if (/연막|오도|함정\s*용의자|거짓\s*단서|위장|페이크/u.test(joined)) {
    return "red-herring";
  }
  if (/단서|증거|흔적|복선|열쇠|혈흔|장부|목격/u.test(joined)) {
    return "clue";
  }
  return "narrative";
}

export function auditMindmapMysteryFairPlay(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MysteryFairPlayAudit {
  const v = nodes.length;
  if (v === 0) {
    return {
      clueNodeIds: [],
      redHerringNodeIds: [],
      revealNodeIds: [],
      unearnedRevealNodeIds: [],
      fairPlayScore: 100,
      isFairPlayBalanced: true,
      summaryKo: "공정 추리 검증 대상 카드 없음",
    };
  }

  const idxById = new Map<string, number>();
  nodes.forEach((n, idx) => idxById.set(n.id, idx));

  // 선할당 Uint8Array(V * V) 방향 도달 가능 행렬 (Warshall Transitive Closure)
  const reach = new Uint8Array(v * v);
  for (const a of arrows) {
    const u = idxById.get(a.fromNodeId);
    const w = idxById.get(a.toNodeId);
    if (u !== undefined && w !== undefined && u !== w) {
      reach[u * v + w] = 1;
    }
  }
  for (let k = 0; k < v; k += 1) {
    const kRow = k * v;
    for (let i = 0; i < v; i += 1) {
      if (reach[i * v + k] === 0) continue;
      const iRow = i * v;
      for (let j = 0; j < v; j += 1) {
        if (reach[kRow + j] === 1) reach[iRow + j] = 1;
      }
    }
  }

  const clueIndices: number[] = [];
  const clueNodeIds: string[] = [];
  const redHerringNodeIds: string[] = [];
  const revealIndices: number[] = [];
  const revealNodeIds: string[] = [];

  nodes.forEach((n, idx) => {
    const role = classifyFairPlayRole(n);
    if (role === "clue") {
      clueIndices.push(idx);
      clueNodeIds.push(n.id);
    } else if (role === "red-herring") {
      redHerringNodeIds.push(n.id);
    } else if (role === "reveal") {
      revealIndices.push(idx);
      revealNodeIds.push(n.id);
    }
  });

  const unearnedRevealNodeIds: string[] = [];
  for (const rIdx of revealIndices) {
    let upstreamClues = 0;
    for (const cIdx of clueIndices) {
      if (reach[cIdx * v + rIdx] === 1) upstreamClues += 1;
    }
    if (upstreamClues < 1) {
      unearnedRevealNodeIds.push(nodes[rIdx]!.id);
    }
  }

  const lackRedHerringPenalty =
    revealNodeIds.length > 0 && redHerringNodeIds.length === 0 ? 14 : 0;
  const fairPlayScore = Math.max(
    0,
    Math.min(100, 100 - unearnedRevealNodeIds.length * 24 - lackRedHerringPenalty),
  );
  const isFairPlayBalanced =
    unearnedRevealNodeIds.length === 0 && lackRedHerringPenalty === 0;

  const summaryKo = isFairPlayBalanced
    ? `공정 추리(Fair-Play) ${fairPlayScore}점 (단서 ${clueNodeIds.length} · 연막 ${redHerringNodeIds.length} · 진상 ${revealNodeIds.length})`
    : `무단서 반전 ${unearnedRevealNodeIds.length}곳 · 연막 ${redHerringNodeIds.length}개 (공정 추리 ${fairPlayScore}점)`;

  return {
    clueNodeIds,
    redHerringNodeIds,
    revealNodeIds,
    unearnedRevealNodeIds,
    fairPlayScore,
    isFairPlayBalanced,
    summaryKo,
  };
}

export function synthesizeFairPlayClueAndFoilBody(node: SpatialBoardNode): string {
  const base = node.bodyKo.trim();
  const suffix =
    "[공정 단서] 독자에게 스쳐 지나가듯 노출되는 물리 증거 1점 / [연막 오도] 겉보기 동기가 뚜렷한 제2용의자 시선 유도";
  if (base.includes("[공정 단서]")) return base;
  return base ? `${base} · ${suffix}` : suffix;
}

export function exportMindmapMysteryFairPlayMarkdown(
  boardTitle: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const audit = auditMindmapMysteryFairPlay(nodes, arrows);
  const lines = [
    `# ${boardTitle || "스토리 마인드맵"} · 공정 추리(Fair-Play Mystery) 검증 리포트`,
    ``,
    `- 종합 진단: ${audit.summaryKo}`,
    `- 식재된 단서 카드: ${audit.clueNodeIds.length}장`,
    `- 연막(Red-Herring) 카드: ${audit.redHerringNodeIds.length}장`,
    `- 진상 폭로(Reveal) 카드: ${audit.revealNodeIds.length}장`,
    `- 선행 단서 미연결 급발진 반전: ${audit.unearnedRevealNodeIds.length}장`,
    ``,
  ];
  return lines.join("\n");
}
