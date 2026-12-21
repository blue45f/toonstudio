/**
 * 연속 대본(Scrivenings) 장면별 분량 편차(CV) · 러셀 정서 원환(Valence-Arousal Circumplex) 감정 궤적 분석기 &
 * 원본 자동 스냅샷 기반 장면 엔딩 전환 후크 보강기 · 정서 호흡 리듬도(`.scene-rhythm.svg`) 출력기.
 *
 * - 선할당 `Float64Array` 버퍼 `[charCount, valence, arousal, hookStrength]` 위에서
 *   장면 간 분량 불균형($CV = \sigma / \mu$)과 동일 정서 단조 정체 구간을 계산한다.
 * - 대사 원문은 100% 보존하며, 보강 직전 변경 대상 장면의 스냅샷을 자동 보관한다.
 */
import {
  createSceneSnapshot,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";

export interface SceneRhythmMetric {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly title: string;
  readonly charLength: number;
  readonly valence: number;
  readonly arousal: number;
  readonly hasEndingHook: boolean;
}

export interface ScriveningsPacingReport {
  readonly metrics: readonly SceneRhythmMetric[];
  readonly lengthCv: number;
  readonly flatEndingSceneIds: readonly string[];
  readonly monotoneValenceRunCount: number;
  readonly pacingHarmonyScore: number;
  readonly needsSceneHookPolish: boolean;
  readonly summaryKo: string;
}

const POS_VALENCE_RE = /미소|따뜻|희망|맹세|신뢰|설렘|구원|승리|빛|안도/gu;
const NEG_VALENCE_RE = /배신|피|차가운|공포|함정|추궁|어둠|붕괴|상처|의심|절망/gu;
const HIGH_AROUSAL_RE = /폭발|질주|격돌|소리치|단검|번쩍|숨이\s*멎|쾅|다급|충격|[!！?？]/gu;
const ENDING_HOOK_RE = /[?？!！…]|\[장면\s*전환\s*후크:/u;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function countMatches(text: string, re: RegExp): number {
  const m = text.match(re);
  return m ? m.length : 0;
}

export function analyzeScriveningsScenePacing(
  scenes: readonly ScriptSceneCard[],
): ScriveningsPacingReport {
  const sorted = [...scenes].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = sorted.length;
  if (n === 0) {
    return {
      metrics: [],
      lengthCv: 0,
      flatEndingSceneIds: [],
      monotoneValenceRunCount: 0,
      pacingHarmonyScore: 100,
      needsSceneHookPolish: false,
      summaryKo: "분석할 연속 장면이 없어요.",
    };
  }

  // 선할당 Float64Array: [charLen, valence, arousal, hasHookFlag]
  const buf = new Float64Array(n * 4);
  let lenSum = 0;

  for (let i = 0; i < n; i += 1) {
    const sc = sorted[i]!;
    const text = `${sc.body}\n${sc.cutNotes}`;
    const cleanLen = Math.max(1, sc.body.trim().length);
    lenSum += cleanLen;

    const pos = countMatches(text, POS_VALENCE_RE);
    const neg = countMatches(text, NEG_VALENCE_RE);
    const aro = countMatches(text, HIGH_AROUSAL_RE);

    const valence = Math.max(-1, Math.min(1, (pos - neg) / Math.max(2, pos + neg + 1)));
    const arousal = Math.max(0.12, Math.min(1, 0.22 + aro * 0.14));
    const tailSlice = sc.body.trim().slice(-42);
    const hasHook = ENDING_HOOK_RE.test(tailSlice) || sc.cutNotes.includes("장면 전환 후크");

    const base = i * 4;
    buf[base] = cleanLen;
    buf[base + 1] = valence;
    buf[base + 2] = arousal;
    buf[base + 3] = hasHook ? 1 : 0;
  }

  const meanLen = lenSum / n;
  let sqDiffSum = 0;
  for (let i = 0; i < n; i += 1) {
    const diff = (buf[i * 4] ?? meanLen) - meanLen;
    sqDiffSum += diff * diff;
  }
  const lengthCv = meanLen > 0 ? Number((Math.sqrt(sqDiffSum / n) / meanLen).toFixed(3)) : 0;

  let monotoneValenceRunCount = 0;
  let runLen = 1;
  for (let i = 1; i < n; i += 1) {
    const prevV = buf[(i - 1) * 4 + 1] ?? 0;
    const currV = buf[i * 4 + 1] ?? 0;
    const prevA = buf[(i - 1) * 4 + 2] ?? 0;
    const currA = buf[i * 4 + 2] ?? 0;
    if (Math.abs(currV - prevV) < 0.12 && Math.abs(currA - prevA) < 0.12) {
      runLen += 1;
      if (runLen === 3) monotoneValenceRunCount += 1;
    } else {
      runLen = 1;
    }
  }

  const metrics: SceneRhythmMetric[] = [];
  const flatEndingSceneIds: string[] = [];

  for (let i = 0; i < n; i += 1) {
    const sc = sorted[i]!;
    const hasEndingHook = (buf[i * 4 + 3] ?? 0) > 0.5;
    if (!hasEndingHook) flatEndingSceneIds.push(sc.id);
    metrics.push({
      sceneId: sc.id,
      sceneNumber: i + 1,
      title: sc.title,
      charLength: buf[i * 4] ?? 0,
      valence: Number((buf[i * 4 + 1] ?? 0).toFixed(3)),
      arousal: Number((buf[i * 4 + 2] ?? 0).toFixed(3)),
      hasEndingHook,
    });
  }

  const cvPenalty = lengthCv > 0.55 ? Math.round((lengthCv - 0.55) * 35) : 0;
  const penalty =
    flatEndingSceneIds.length * 14 + monotoneValenceRunCount * 15 + cvPenalty;
  const pacingHarmonyScore = Math.max(0, Math.min(100, 100 - penalty));
  const needsSceneHookPolish =
    flatEndingSceneIds.length > 0 || monotoneValenceRunCount > 0;

  const summaryKo = needsSceneHookPolish
    ? `장면 전환 후크 미비 ${flatEndingSceneIds.length}곳 · 분량 편차 CV ${lengthCv} · 호흡 조화 ${pacingHarmonyScore}점`
    : `연속 장면 호흡 조화 ${pacingHarmonyScore}점 (전 장면 전환 후크 확보 · CV ${lengthCv})`;

  return {
    metrics,
    lengthCv,
    flatEndingSceneIds,
    monotoneValenceRunCount,
    pacingHarmonyScore,
    needsSceneHookPolish,
    summaryKo,
  };
}

const TRANSITION_HOOK_CUES: readonly string[] = [
  "[장면 전환 후크: 닫히는 문틈 너머로 미처 감추지 못한 단서가 스치며 다음 장면의 정적과 맞물린다…]",
  "[장면 전환 후크: 대답 대신 멈춰 선 발끝 위로 반대편 공간의 날카로운 그림자가 겹쳐진다!]",
  "[장면 전환 후크: 마지막 여운이 채 가시기 전, 다음 무대의 갑작스러운 파열음이 컷 경계를 가른다!]",
];

/**
 * 대사 원문은 100% 보존하고 수정 전 자동 스냅샷을 남긴 뒤, 평탄하게 끝나는 장면 말미에 시각 전환 후크 지문을 보강한다.
 */
export function rebalanceScriveningsSceneHooksWithSnapshots(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  timestampIso: string,
): {
  readonly nextScenes: readonly ScriptSceneCard[];
  readonly nextSnapshots: readonly SceneSnapshotRecord[];
  readonly polishedSceneCount: number;
  readonly afterReport: ScriveningsPacingReport;
} {
  const before = analyzeScriveningsScenePacing(scenes);
  const targetIds = new Set(before.flatEndingSceneIds);
  if (targetIds.size === 0) {
    return {
      nextScenes: scenes,
      nextSnapshots: snapshots,
      polishedSceneCount: 0,
      afterReport: before,
    };
  }

  const createdSnaps: SceneSnapshotRecord[] = [];
  let polishedSceneCount = 0;

  const nextScenes = scenes.map((sc, idx) => {
    if (!targetIds.has(sc.id)) return sc;
    createdSnaps.push(createSceneSnapshot(sc, "장면 후크 보강 전 자동 백업", timestampIso));
    const cue = TRANSITION_HOOK_CUES[(polishedSceneCount + idx) % TRANSITION_HOOK_CUES.length]!;
    polishedSceneCount += 1;
    const trimmedBody = sc.body.trimEnd();
    return {
      ...sc,
      body: trimmedBody ? `${trimmedBody}\n${cue}` : cue,
    };
  });

  const existingIds = new Set(createdSnaps.map((s) => s.snapshotId));
  const nextSnapshots = [
    ...createdSnaps,
    ...snapshots.filter((s) => !existingIds.has(s.snapshotId)),
  ];

  return {
    nextScenes,
    nextSnapshots,
    polishedSceneCount,
    afterReport: analyzeScriveningsScenePacing(nextScenes),
  };
}

export function exportScriveningsSceneRhythmChartSvg(
  title: string,
  report: ScriveningsPacingReport,
): string {
  const width = 540;
  const height = 228;
  const n = Math.max(1, report.metrics.length);
  const maxLen = Math.max(1, ...report.metrics.map((m) => m.charLength));
  const slotW = Math.min(96, Math.floor(460 / n));

  const barsAndNodes = report.metrics
    .map((m, idx) => {
      const cx = 56 + idx * slotW + slotW * 0.42;
      const barH = Math.max(14, Math.round((m.charLength / maxLen) * 86));
      const barY = 184 - barH;
      const arousalY = Number((176 - m.arousal * 92).toFixed(1));
      const tone = m.valence >= 0 ? "oklch(0.68 0.17 175)" : "oklch(0.63 0.20 26)";
      return `<g data-scene-id="${escapeXml(m.sceneId)}">
  <rect x="${(cx - 14).toFixed(1)}" y="${barY}" width="28" height="${barH}" rx="5" fill="${tone}" opacity="0.82" />
  <circle cx="${cx.toFixed(1)}" cy="${arousalY}" r="5.5" fill="oklch(0.84 0.16 82)" stroke="oklch(0.18 0.02 255)" stroke-width="1.4" />
  <text x="${cx.toFixed(1)}" y="202" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.90 0.01 255)">S${m.sceneNumber}</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-scrivenings-rhythm-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="26" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "연속 대본")} · 장면 분량 &amp; 정서 각성도(Valence-Arousal) 리듬표</text>`,
    `  <text x="18" y="44" font-size="10.5" fill="oklch(0.75 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="36" y1="184" x2="${width - 24}" y2="184" stroke="oklch(0.34 0.03 255)" />`,
    barsAndNodes,
    `</svg>`,
  ].join("\n");
}
