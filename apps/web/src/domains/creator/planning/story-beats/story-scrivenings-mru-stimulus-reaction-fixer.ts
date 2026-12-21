/**
 * 연속 대본(Scrivenings) 자극-반응 단위(MRU: Motivation-Reaction Unit — 외부 자극 → 신체 반사/행동)
 * 인과 어순 감사기 & 대사 원문 보존 자동 재배열기(`.mru-audit.md`).
 *
 * - 선할당 `Int32Array(lineCount * 3)` `[isDialogue, hasReactionLead, hasTrailingStimulus]` 위에서
 *   대사 줄(`"..."`, `화자: ...`)은 100% 건드리지 않고,
 *   지문 속 전도된 인과 문장(예: `"비명을 삼키며 창문이 깨지는 소리를 들었다"`)을 탐지해
 *   생리학적 인과 순서(`외부 자극 → 신체 반응`)로 자동 재배열하고 스냅샷을 백업한다.
 */
import {
  createSceneSnapshot,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";

export interface MruInversionFinding {
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly originalLine: string;
  readonly suggestedCausalLine: string;
}

export interface ScriveningsMruAuditReport {
  readonly findings: readonly MruInversionFinding[];
  readonly invertedCount: number;
  readonly causalOrderScore: number;
  readonly isMruClean: boolean;
  readonly summaryKo: string;
}

const DIALOGUE_LINE_RE = /^\s*(?:["“「『]|[^:\n]{1,16}\s*[:：])/u;

// "반응절(움찔하며/비명을 삼키며/뒷걸음질 치며/숨을 멈춘 채) + 외부 자극 지각절(...소리를 들었다/...것을 보았다/...총성이 울렸다)"
const INVERTED_MRU_CLAUSE_RE =
  /^([^"“「『\n]*?(?:움찔하|비명을\s*삼키|뒷걸음질\s*치|숨을\s*멈춘|몸을\s*낮추|고개를\s*돌리)(?:며|고|자|\s*채))\s+(.+?(?:소리를\s*들었|것을\s*보았|모습을\s*발견했|기척을\s*느꼈|섬광이\s*번쩍였|충격이\s*전해졌)[다어].*)$/u;

function rewriteInvertedMruLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || DIALOGUE_LINE_RE.test(trimmed)) return null;
  const match = INVERTED_MRU_CLAUSE_RE.exec(trimmed);
  if (!match) return null;

  const reactionClause = (match[1] ?? "").trim();
  const stimulusClause = (match[2] ?? "").trim().replace(/[.。]+$/u, "");
  if (!reactionClause || !stimulusClause) return null;

  const normalizedReaction = reactionClause
    .replace(/움찔하며$/u, "그제야 어깨를 움찔 떨었다.")
    .replace(/비명을\s*삼키며$/u, "급히 입을 막아 비명을 삼켰다.")
    .replace(/뒷걸음질\s*치며$/u, "반사적으로 한 걸음 뒷걸음질 쳤다.")
    .replace(/숨을\s*멈춘\s*채$/u, "순간 숨을 멈췄다.")
    .replace(/몸을\s*낮추며$/u, "즉시 자세를 낮췄다.")
    .replace(/고개를\s*돌리며$/u, "재빨리 고개를 돌렸다.");

  const finalReaction =
    normalizedReaction === reactionClause ? `${reactionClause} 반사적으로 몸을 굳혔다.` : normalizedReaction;
  return `${stimulusClause}. ${finalReaction}`;
}

export function auditScriveningsMruCausalOrder(
  scenes: readonly ScriptSceneCard[],
): ScriveningsMruAuditReport {
  const findings: MruInversionFinding[] = [];

  for (let s = 0; s < scenes.length; s += 1) {
    const scene = scenes[s]!;
    const lines = scene.body.split("\n");
    // 선할당 Int32Array(lines.length * 3): [isDialogue, isInverted, lineLen]
    const flags = new Int32Array(Math.max(1, lines.length) * 3);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const base = i * 3;
      flags[base + 2] = line.length;
      if (DIALOGUE_LINE_RE.test(line)) {
        flags[base] = 1;
        continue;
      }
      const rewritten = rewriteInvertedMruLine(line);
      if (rewritten) {
        flags[base + 1] = 1;
        findings.push({
          sceneId: scene.id,
          sceneTitle: scene.title,
          originalLine: line.trim(),
          suggestedCausalLine: rewritten,
        });
      }
    }
  }

  const invertedCount = findings.length;
  const causalOrderScore = Math.max(35, 100 - invertedCount * 18);
  const isMruClean = invertedCount === 0;
  const summaryKo = isMruClean
    ? `자극→반응(MRU) 인과 어순 ${causalOrderScore}점`
    : `반응 선행 어순 전도 ${invertedCount}곳 (자극→반응 교정 가능)`;

  return {
    findings,
    invertedCount,
    causalOrderScore,
    isMruClean,
    summaryKo,
  };
}

export function repairScriveningsMruOrderWithSnapshots(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  nowIso: string,
): {
  readonly nextScenes: readonly ScriptSceneCard[];
  readonly nextSnapshots: readonly SceneSnapshotRecord[];
  readonly repairedCount: number;
  readonly afterReport: ScriveningsMruAuditReport;
} {
  let repairedCount = 0;
  const addedSnapshots: SceneSnapshotRecord[] = [];

  const nextScenes = scenes.map((scene) => {
    const lines = scene.body.split("\n");
    let sceneChanged = false;
    const nextLines = lines.map((line) => {
      const rewritten = rewriteInvertedMruLine(line);
      if (!rewritten) return line;
      sceneChanged = true;
      repairedCount += 1;
      return rewritten;
    });

    if (!sceneChanged) return scene;
    addedSnapshots.push(
      createSceneSnapshot(scene, `MRU 자극→반응 교정 전 (${scene.title})`, nowIso),
    );
    return {
      ...scene,
      body: nextLines.join("\n"),
    };
  });

  if (repairedCount === 0) {
    return {
      nextScenes: scenes,
      nextSnapshots: snapshots,
      repairedCount: 0,
      afterReport: auditScriveningsMruCausalOrder(scenes),
    };
  }

  const existingIds = new Set(addedSnapshots.map((s) => s.snapshotId));
  const nextSnapshots = [
    ...addedSnapshots,
    ...snapshots.filter((s) => !existingIds.has(s.snapshotId)),
  ];

  return {
    nextScenes,
    nextSnapshots,
    repairedCount,
    afterReport: auditScriveningsMruCausalOrder(nextScenes),
  };
}

export function exportScriveningsMruAuditMarkdown(
  title: string,
  scenes: readonly ScriptSceneCard[],
): string {
  const report = auditScriveningsMruCausalOrder(scenes);
  const rows =
    report.findings.length === 0
      ? ["- 모든 지문이 외부 자극 → 신체 반응(MRU) 인과 순서를 지키고 있어요."]
      : report.findings.map(
          (f, idx) =>
            `- ${idx + 1}. **[${f.sceneTitle}]** 전도 원문: \`${f.originalLine}\` → 인과 교정: \`${f.suggestedCausalLine}\``,
        );

  return [
    `# ${title.trim() || "연속 대본"} — 자극-반응 단위(MRU) 인과 어순 감사표`,
    "",
    `- 요약: ${report.summaryKo}`,
    `- 전도 문장 수: ${report.invertedCount}건`,
    "",
    "## 상세 진단",
    ...rows,
    "",
  ].join("\n");
}
