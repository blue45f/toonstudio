/**
 * 스크리브닝스 연속 대본 × 세계관 코덱스(Codex) 동시 출현 양의 점별 상호정보량(PPMI) 친화도 그래프,
 * 폐기·격리 설정(Deprecated/Quarantined Lore) 및 비정본 별칭(Alias Drift) 비파괴 자동 정본화(한국어 조사 호응 · 스냅샷 백업),
 * Schema.org JSON-LD(`CreativeWork`) 내장 세계관 설정집 백과(`.md`) 익스포터.
 */
import {
  compileCodexMatcher,
  createSceneSnapshot,
  scanTextForCodexMatches,
  type CodexEntityEntry,
  type CodexEntityKind,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import { isScriptDialogueLine } from "../../writer-room/scrivenings-korean-editorial-bridge";

export interface CodexEntityPpmiEdge {
  readonly entityAId: string;
  readonly entityACanonical: string;
  readonly entityBId: string;
  readonly entityBCanonical: string;
  readonly coSceneCount: number;
  readonly ppmiBits: number;
}

export interface ScriveningsCodexContinuityAudit {
  readonly totalMentionCount: number;
  readonly retiredLeakCount: number;
  readonly nonCanonicalAliasDriftCount: number;
  readonly actionableSceneIds: readonly string[];
  readonly topAffinityEdges: readonly CodexEntityPpmiEdge[];
  readonly orphanConfirmedEntityNames: readonly string[];
  readonly summaryKo: string;
}

export interface CanonicalizeScriveningsLoreResult {
  readonly nextScenes: readonly ScriptSceneCard[];
  readonly nextSnapshots: readonly SceneSnapshotRecord[];
  readonly migratedMentionCount: number;
  readonly touchedSceneIds: readonly string[];
  readonly afterAudit: ScriveningsCodexContinuityAudit;
}

/** 한글 마지막 음절의 종성(받침) 유무를 판별한다 (`ㄹ` 받침 여부 별도 반환). */
function inspectHangulFinalJongseong(word: string): {
  readonly hasBatchim: boolean;
  readonly isRieul: boolean;
} {
  const clean = word.trim();
  if (!clean) return { hasBatchim: false, isRieul: false };
  const code = clean.charCodeAt(clean.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return { hasBatchim: false, isRieul: false };
  const jong = (code - 0xac00) % 28;
  return { hasBatchim: jong !== 0, isRieul: jong === 8 };
}

const PARTICLE_PAIRS: ReadonlyArray<{
  readonly withBatchim: string;
  readonly withoutBatchim: string;
  readonly rieulUsesWithout?: boolean;
}> = Object.freeze([
  { withBatchim: "으로", withoutBatchim: "로", rieulUsesWithout: true },
  { withBatchim: "은", withoutBatchim: "는" },
  { withBatchim: "이", withoutBatchim: "가" },
  { withBatchim: "을", withoutBatchim: "를" },
  { withBatchim: "과", withoutBatchim: "와" },
]);

/** 치환된 고유명사 뒤의 한국어 조사(`은/는`, `이/가`, `을/를`, `과/와`, `으로/로`)를 새 받침에 맞춰 자연스럽게 호응시킨다. */
function harmonizeTrailingKoreanParticle(replacementCanonical: string, rightRemainder: string): string {
  const { hasBatchim, isRieul } = inspectHangulFinalJongseong(replacementCanonical);
  for (const pair of PARTICLE_PAIRS) {
    const matchesWith = rightRemainder.startsWith(pair.withBatchim);
    const matchesWithout = !matchesWith && rightRemainder.startsWith(pair.withoutBatchim);
    if (!matchesWith && !matchesWithout) continue;
    const matchedParticle = matchesWith ? pair.withBatchim : pair.withoutBatchim;
    const afterParticle = rightRemainder.slice(matchedParticle.length);
    // 조사 바로 뒤가 공백·문장부호·줄끝일 때만 조사로 확정 (일반 어절 앞글자 오탐 방지)
    if (afterParticle.length > 0 && !/^[\s.,!?;:)"'\]…·]/u.test(afterParticle)) continue;
    const useWithout = !hasBatchim || (pair.rieulUsesWithout === true && isRieul);
    const nextParticle = useWithout ? pair.withoutBatchim : pair.withBatchim;
    return `${nextParticle}${afterParticle}`;
  }
  return rightRemainder;
}

function pickSuccessorForRetiredEntity(
  retired: CodexEntityEntry,
  allEntries: readonly CodexEntityEntry[],
): CodexEntityEntry | null {
  const sameKindConfirmed = allEntries.filter(
    (e) => e.id !== retired.id && e.kind === retired.kind && e.status === "confirmed",
  );
  if (sameKindConfirmed.length > 0) return sameKindConfirmed[0]!;
  return allEntries.find((e) => e.id !== retired.id && e.status === "confirmed") ?? null;
}

/**
 * 전체 장면×코덱스 출현 행렬(`Int32Array`)에서 PPMI 친화도 간선, 폐기 설정 누수, 비정본 별칭 혼용을 진단한다.
 */
export function analyzeScriveningsCodexAffinityAndDrift(
  scenes: readonly ScriptSceneCard[],
  codexEntries: readonly CodexEntityEntry[],
): ScriveningsCodexContinuityAudit {
  const matcher = compileCodexMatcher(codexEntries);
  const sCount = scenes.length;
  const eCount = codexEntries.length;
  if (sCount === 0 || eCount === 0) {
    return {
      totalMentionCount: 0,
      retiredLeakCount: 0,
      nonCanonicalAliasDriftCount: 0,
      actionableSceneIds: [],
      topAffinityEdges: [],
      orphanConfirmedEntityNames: [],
      summaryKo: "장면과 코덱스 항목이 연결되면 설정 친화도(PPMI)가 계산돼요.",
    };
  }

  const entityIdxById = new Map<string, number>();
  codexEntries.forEach((e, idx) => entityIdxById.set(e.id, idx));

  const incidence = new Uint8Array(sCount * eCount);
  const entitySceneFreq = new Int32Array(eCount);
  let totalMentionCount = 0;
  let retiredLeakCount = 0;
  let nonCanonicalAliasDriftCount = 0;
  const actionableSet = new Set<string>();

  scenes.forEach((scene, sIdx) => {
    const lines = `${scene.body}\n${scene.cutNotes}`.split("\n");
    for (const line of lines) {
      const isDialogue = isScriptDialogueLine(line);
      const matches = scanTextForCodexMatches(line, matcher);
      for (const m of matches) {
        totalMentionCount += 1;
        const eIdx = entityIdxById.get(m.entityId);
        if (eIdx !== undefined && incidence[sIdx * eCount + eIdx] === 0) {
          incidence[sIdx * eCount + eIdx] = 1;
          entitySceneFreq[eIdx] = (entitySceneFreq[eIdx] ?? 0) + 1;
        }
        const isRetired = m.status === "deprecated" || m.status === "quarantined";
        if (isRetired) {
          retiredLeakCount += 1;
          actionableSet.add(scene.id);
        } else if (!isDialogue && m.matchedSurface !== m.canonical) {
          nonCanonicalAliasDriftCount += 1;
          actionableSet.add(scene.id);
        }
      }
    }
  });

  // 양의 점별 상호정보량 PPMI(A, B) = max(0, log2((N * c_AB) / (c_A * c_B)))
  const edges: CodexEntityPpmiEdge[] = [];
  for (let a = 0; a < eCount; a += 1) {
    const freqA = entitySceneFreq[a] ?? 0;
    if (freqA === 0) continue;
    for (let b = a + 1; b < eCount; b += 1) {
      const freqB = entitySceneFreq[b] ?? 0;
      if (freqB === 0) continue;
      let coCount = 0;
      for (let s = 0; s < sCount; s += 1) {
        if (incidence[s * eCount + a] === 1 && incidence[s * eCount + b] === 1) {
          coCount += 1;
        }
      }
      if (coCount > 0) {
        const ratio = (sCount * coCount) / (freqA * freqB);
        const ppmi = Math.max(0, Math.log2(Math.max(1, ratio)));
        edges.push({
          entityAId: codexEntries[a]!.id,
          entityACanonical: codexEntries[a]!.canonical,
          entityBId: codexEntries[b]!.id,
          entityBCanonical: codexEntries[b]!.canonical,
          coSceneCount: coCount,
          ppmiBits: Number(ppmi.toFixed(2)),
        });
      }
    }
  }
  edges.sort((x, y) => y.coSceneCount - x.coSceneCount || y.ppmiBits - x.ppmiBits);

  const orphanConfirmedEntityNames = codexEntries
    .filter((e, idx) => e.status === "confirmed" && (entitySceneFreq[idx] ?? 0) === 0)
    .map((e) => e.canonical);

  const issueTotal = retiredLeakCount + nonCanonicalAliasDriftCount;
  const summaryKo =
    issueTotal > 0
      ? `폐기 설정 ${retiredLeakCount}건 · 지문 별칭 혼용 ${nonCanonicalAliasDriftCount}건 감지 (PPMI 결속 ${edges.length}쌍)`
      : `코덱스 정본 표기 일관 · PPMI 서사 결속 ${edges.length}쌍`;

  return {
    totalMentionCount,
    retiredLeakCount,
    nonCanonicalAliasDriftCount,
    actionableSceneIds: [...actionableSet],
    topAffinityEdges: edges.slice(0, 8),
    orphanConfirmedEntityNames,
    summaryKo,
  };
}

function rewriteLineCodexMentions(
  line: string,
  matcher: ReturnType<typeof compileCodexMatcher>,
  entityById: ReadonlyMap<string, CodexEntityEntry>,
  allEntries: readonly CodexEntityEntry[],
): { readonly text: string; readonly count: number } {
  const isDialogue = isScriptDialogueLine(line);
  const matches = scanTextForCodexMatches(line, matcher);
  if (matches.length === 0) return { text: line, count: 0 };

  let out = line;
  let migrated = 0;
  // 뒤에서 앞으로 치환해 앞쪽 오프셋을 보존
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const m = matches[i]!;
    const entity = entityById.get(m.entityId);
    if (!entity) continue;

    let targetCanonical: string | null = null;
    if (entity.status === "deprecated" || entity.status === "quarantined") {
      const successor = pickSuccessorForRetiredEntity(entity, allEntries);
      targetCanonical = successor ? successor.canonical : null;
    } else if (!isDialogue && m.matchedSurface !== entity.canonical) {
      targetCanonical = entity.canonical;
    }

    if (targetCanonical && targetCanonical !== m.matchedSurface) {
      const prefix = out.slice(0, m.startOffset);
      const rightRemainder = harmonizeTrailingKoreanParticle(
        targetCanonical,
        out.slice(m.endOffset),
      );
      out = `${prefix}${targetCanonical}${rightRemainder}`;
      migrated += 1;
    }
  }
  return { text: out, count: migrated };
}

/**
 * 폐기·격리된 코덱스 설정 언급을 확정(confirmed) 후속 정본으로 마이그레이션하고,
 * 캐릭터 대사 줄은 보호한 채 지문 속 비정본 별칭을 한국어 조사 호응까지 맞춰 정본화하며 원본 스냅샷을 자동 박제한다.
 */
export function canonicalizeScriveningsLoreWithSnapshots(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  codexEntries: readonly CodexEntityEntry[],
  capturedAtIso = new Date().toISOString(),
): CanonicalizeScriveningsLoreResult {
  const matcher = compileCodexMatcher(codexEntries);
  const entityById = new Map(codexEntries.map((e) => [e.id, e]));
  const addedSnapshots: SceneSnapshotRecord[] = [];
  const touchedSceneIds: string[] = [];
  let migratedMentionCount = 0;

  const nextScenes = scenes.map((scene) => {
    let sceneCount = 0;
    const nextBody = scene.body
      .split("\n")
      .map((ln) => {
        const r = rewriteLineCodexMentions(ln, matcher, entityById, codexEntries);
        sceneCount += r.count;
        return r.text;
      })
      .join("\n");
    const nextNotes = scene.cutNotes
      .split("\n")
      .map((ln) => {
        const r = rewriteLineCodexMentions(ln, matcher, entityById, codexEntries);
        sceneCount += r.count;
        return r.text;
      })
      .join("\n");

    if (sceneCount === 0 || (nextBody === scene.body && nextNotes === scene.cutNotes)) {
      return scene;
    }
    migratedMentionCount += sceneCount;
    touchedSceneIds.push(scene.id);
    addedSnapshots.push(createSceneSnapshot(scene, "코덱스 정본화 전 자동 백업", capturedAtIso));
    return Object.freeze({
      ...scene,
      body: nextBody,
      cutNotes: nextNotes,
    });
  });

  const existingIds = new Set(addedSnapshots.map((s) => s.snapshotId));
  const mergedSnapshots = [
    ...addedSnapshots,
    ...snapshots.filter((s) => !existingIds.has(s.snapshotId)),
  ];

  return {
    nextScenes,
    nextSnapshots: mergedSnapshots,
    migratedMentionCount,
    touchedSceneIds,
    afterAudit: analyzeScriveningsCodexAffinityAndDrift(nextScenes, codexEntries),
  };
}

const KIND_HEADER_KO: Readonly<Record<CodexEntityKind, string>> = Object.freeze({
  character: "등장인물 (Characters)",
  location: "주요 장소 (Locations)",
  item: "핵심 소품·유물 (Artifacts & Props)",
  lore: "세계관 법칙·세력 (World Lore)",
});

/**
 * 세계관 코덱스 사전, PPMI 서사 결속 행렬 및 Schema.org JSON-LD 지식 그래프를 통합한
 * 편집부·공동 작가 공유용 설정집 백과(`.md`)를 생성한다.
 */
export function exportCodexWorldbuildingCompendiumMarkdown(
  projectTitle: string,
  scenes: readonly ScriptSceneCard[],
  codexEntries: readonly CodexEntityEntry[],
): string {
  const audit = analyzeScriveningsCodexAffinityAndDrift(scenes, codexEntries);
  const title = projectTitle.trim() || "스토리 아틀리에 세계관";
  const activeEntries = codexEntries.filter(
    (e) => e.status !== "deprecated" && e.status !== "quarantined",
  );

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: `${title} 공식 세계관 코덱스`,
    character: activeEntries
      .filter((e) => e.kind === "character")
      .map((c) => ({
        "@type": "Person",
        identifier: c.id,
        name: c.canonical,
        alternateName: c.aliases,
        description: c.summary,
      })),
    spatialCoverage: activeEntries
      .filter((e) => e.kind === "location")
      .map((loc) => ({
        "@type": "Place",
        identifier: loc.id,
        name: loc.canonical,
        description: loc.summary,
      })),
  };

  const sections: string[] = [
    `# ${title} — 세계관 코덱스 & 서사 결속 백과`,
    "",
    `- **총 등록 엔티티**: ${codexEntries.length}건 (확정·추정 ${activeEntries.length}건) · **본문 검출**: ${audit.totalMentionCount}회`,
    `- **정본 일관성 진단**: ${audit.summaryKo}`,
    "",
  ];

  for (const kind of ["character", "location", "item", "lore"] as const) {
    const group = activeEntries.filter((e) => e.kind === kind);
    if (group.length === 0) continue;
    sections.push(`## ${KIND_HEADER_KO[kind]}`, "");
    for (const item of group) {
      const aliasNote = item.aliases.length > 0 ? ` (별칭: ${item.aliases.join(", ")})` : "";
      const voiceNote = item.voiceTone ? ` · 말투: ${item.voiceTone}` : "";
      sections.push(`- **${item.canonical}**${aliasNote}: ${item.summary}${voiceNote}`);
    }
    sections.push("");
  }

  if (audit.topAffinityEdges.length > 0) {
    sections.push(
      "## 엔티티 동시 출현 친화도 (PPMI Graph)",
      "",
      "| 엔티티 A | 엔티티 B | 공동 등장 장면 | PPMI 결속도(bit) |",
      "| --- | --- | --- | --- |",
      ...audit.topAffinityEdges.map(
        (e) => `| ${e.entityACanonical} | ${e.entityBCanonical} | ${e.coSceneCount}장면 | ${e.ppmiBits} |`,
      ),
      "",
    );
  }

  sections.push("```json", JSON.stringify(jsonLd, null, 2), "```", "");
  return sections.join("\n");
}
