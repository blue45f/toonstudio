/**
 * 연속 대본(Scrivenings) 장면 도입부 지체 없는 진입("Enter Late · In Medias Res") 감사기 &
 * 대사 보존 상투 도입 지문 압축기(`.in-medias-res.md`).
 *
 * - 선할당 `Int32Array(sceneCount * 3)` `[hasSlowLeadIn, lineCount, kineticScore]` 위에서
 *   장면 첫 비대사 지문이 상투적인 날씨·시간 경과 설명(예: `"아침 해가 밝았다."`, `"시간이 흘러 다음 날이 되었다."`)으로
 *   늘어지는 구간을 탐지해, 대사 줄은 100% 보존한 채 즉각적 현장 동작 지문으로 압축하고 자동 스냅샷을 백업한다.
 */
import {
  createSceneSnapshot,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";

export interface SlowOpeningFinding {
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly slowOpeningLine: string;
  readonly sharpenedKineticLine: string;
}

export interface ScriveningsInMediasResReport {
  readonly findings: readonly SlowOpeningFinding[];
  readonly slowSceneCount: number;
  readonly entryVelocityScore: number;
  readonly isInMediasResSharp: boolean;
  readonly summaryKo: string;
}

const DIALOGUE_LINE_RE = /^\s*(?:["“「『]|[^:\n]{1,16}\s*[:：])/u;

const THROAT_CLEARING_OPENING_RE =
  /^(?:아침\s*해가\s*밝았|시간이\s*흘러\s*다음\s*날이\s*되었|그날도\s*평소와\s*다름없는|어느덧\s*밤이\s*깊어|며칠의\s*시간이\s*지나고|조용한\s*아침이\s*찾아왔).*$/u;

function sharpenSlowOpeningLine(line: string, sceneTitle: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || DIALOGUE_LINE_RE.test(trimmed)) return null;
  if (!THROAT_CLEARING_OPENING_RE.test(trimmed)) return null;
  const anchor = sceneTitle.trim() || "현장";
  return `${anchor} 한복판, 채 가시지 않은 긴장 속에 인물의 손끝이 먼저 움직인다.`;
}

export function auditScriveningsInMediasResOpenings(
  scenes: readonly ScriptSceneCard[],
): ScriveningsInMediasResReport {
  const n = scenes.length;
  // 선할당 Int32Array(n * 3): [hasSlowLeadIn, lineCount, kineticScore]
  const buf = new Int32Array(Math.max(1, n) * 3);
  const findings: SlowOpeningFinding[] = [];

  for (let i = 0; i < n; i += 1) {
    const scene = scenes[i]!;
    const lines = scene.body.split("\n");
    const base = i * 3;
    buf[base + 1] = lines.length;

    const firstStageIdx = lines.findIndex(
      (l) => l.trim().length > 0 && !DIALOGUE_LINE_RE.test(l),
    );
    if (firstStageIdx >= 0 && firstStageIdx <= 1) {
      const candidate = lines[firstStageIdx] ?? "";
      const sharpened = sharpenSlowOpeningLine(candidate, scene.title);
      if (sharpened) {
        buf[base] = 1;
        buf[base + 2] = 55;
        findings.push({
          sceneId: scene.id,
          sceneTitle: scene.title,
          slowOpeningLine: candidate.trim(),
          sharpenedKineticLine: sharpened,
        });
        continue;
      }
    }
    buf[base + 2] = 100;
  }

  const slowSceneCount = findings.length;
  const entryVelocityScore = Math.max(35, 100 - slowSceneCount * 20);
  const isInMediasResSharp = slowSceneCount === 0;
  const summaryKo = isInMediasResSharp
    ? `장면 즉각 진입(In Medias Res) ${entryVelocityScore}점`
    : `도입 지체 상투문 ${slowSceneCount}개 장면 (즉각 진입 압축 가능)`;

  return {
    findings,
    slowSceneCount,
    entryVelocityScore,
    isInMediasResSharp,
    summaryKo,
  };
}

export function trimSceneThroatClearingOpeningsWithSnapshots(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  nowIso: string,
): {
  readonly nextScenes: readonly ScriptSceneCard[];
  readonly nextSnapshots: readonly SceneSnapshotRecord[];
  readonly trimmedSceneCount: number;
  readonly afterReport: ScriveningsInMediasResReport;
} {
  let trimmedSceneCount = 0;
  const addedSnapshots: SceneSnapshotRecord[] = [];

  const nextScenes = scenes.map((scene) => {
    const lines = scene.body.split("\n");
    const firstStageIdx = lines.findIndex(
      (l) => l.trim().length > 0 && !DIALOGUE_LINE_RE.test(l),
    );
    if (firstStageIdx < 0 || firstStageIdx > 1) return scene;

    const sharpened = sharpenSlowOpeningLine(lines[firstStageIdx] ?? "", scene.title);
    if (!sharpened) return scene;

    trimmedSceneCount += 1;
    addedSnapshots.push(
      createSceneSnapshot(scene, `도입 즉각 진입 압축 전 (${scene.title})`, nowIso),
    );
    const copy = [...lines];
    copy[firstStageIdx] = sharpened;
    return {
      ...scene,
      body: copy.join("\n"),
    };
  });

  if (trimmedSceneCount === 0) {
    return {
      nextScenes: scenes,
      nextSnapshots: snapshots,
      trimmedSceneCount: 0,
      afterReport: auditScriveningsInMediasResOpenings(scenes),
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
    trimmedSceneCount,
    afterReport: auditScriveningsInMediasResOpenings(nextScenes),
  };
}

export function exportScriveningsInMediasResMarkdown(
  title: string,
  scenes: readonly ScriptSceneCard[],
): string {
  const report = auditScriveningsInMediasResOpenings(scenes);
  const items =
    report.findings.length === 0
      ? ["- 모든 장면이 불필요한 날씨·시간 상투어 없이 현장 동작으로 즉시 진입하고 있어요."]
      : report.findings.map(
          (f, idx) =>
            `- ${idx + 1}. **[${f.sceneTitle}]** 지체 원문: \`${f.slowOpeningLine}\` → 즉각 진입: \`${f.sharpenedKineticLine}\``,
        );

  return [
    `# ${title.trim() || "연속 대본"} — 장면 즉각 진입(In Medias Res) 점검표`,
    "",
    `- 진단 요약: ${report.summaryKo}`,
    "",
    "## 장면별 도입부 진단",
    ...items,
    "",
  ].join("\n");
}
