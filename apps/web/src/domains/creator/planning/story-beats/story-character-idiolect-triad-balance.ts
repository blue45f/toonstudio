/**
 * 등장인물 8차원 어투 지문(Idiolect Fingerprint) 코사인 변별도 감사기 &
 * Heider 부호 삼각 균형 이론(Signed Structural Balance Triad: σ_ab·σ_bc·σ_ca = ±1) 역학 분석기.
 *
 * - 화자명을 가렸을 때 누구 대사인지 구분되지 않는 '천편일률 대사병(Same-Voice Clone)'을
 *   선할당 `Float64Array`(`charCount × 8`) 특징 행렬의 쌍별 코사인 유사도(`>= 0.94`)로 적발한다.
 * - 등장인물 쌍별 우호(`+1`)·적대(`-1`) 부호 그래프에서 삼각 관계의 구조적 균형(`+1`)과
 *   고긴장 불균형 삼각 갈등(`-1`: 배신·삼각 대립·3자 대치)을 정량화한다.
 * - 대사 원문은 100% 보존한 채 유사 화법 충돌 컷에 인물 바이블 기반 고유 연기 버릇 지문을 주입하고
 *   성우·연출팀 공유용 어투 지문 & 삼각 역학 행렬(`.tsv`)을 출고한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

const IDIOLECT_DIMS = 8;

export interface CharacterIdiolectProfile {
  readonly speaker: string;
  readonly utteranceCount: number;
  readonly meanCharsPerLine: number;
  readonly honorificRatio: number;
  readonly interrogativeRatio: number;
  readonly exclamatoryRatio: number;
  readonly hesitationEllipsisRatio: number;
  readonly imperativeRatio: number;
  readonly lexicalDiversityTtr: number;
  readonly distinctivenessPct: number;
}

export interface VoiceClonePairFinding {
  readonly speakerA: string;
  readonly speakerB: string;
  readonly cosineSimilarity: number;
  readonly collisionCutNumbers: readonly number[];
}

export interface HeiderSignedTriad {
  readonly actors: readonly [string, string, string];
  readonly signs: readonly [1 | -1, 1 | -1, 1 | -1];
  readonly productSign: 1 | -1;
  readonly archetypeKo: string;
}

export interface CharacterIdiolectAndTriadReport {
  readonly profiles: readonly CharacterIdiolectProfile[];
  readonly voiceClonePairs: readonly VoiceClonePairFinding[];
  readonly triads: readonly HeiderSignedTriad[];
  readonly balancedTriadCount: number;
  readonly unbalancedTensionTriadCount: number;
  readonly voiceSeparationScore: number;
  readonly summaryKo: string;
}

const HOSTILE_RE = /배신|죽|비켜|입 다물|가만두지|거짓말|용서 못|꺼져|적|감히|끝내|함정|증오/u;
const ALLY_RE = /믿어|함께|고마워|지켜|도와|약속|괜찮아|다행|우리|안심|부탁/u;

function scoreEdgeSign(texts: readonly string[]): 1 | -1 {
  let score = 0;
  for (const t of texts) {
    if (HOSTILE_RE.test(t) || t.includes("!")) score -= 1.1;
    if (ALLY_RE.test(t)) score += 1.25;
  }
  return score < 0 ? -1 : 1;
}

/**
 * 선할당 `Float64Array` 특징 행렬과 부호 인접 행렬로 인물별 어투 변별도 및 Heider 삼각 균형을 분석한다.
 */
export function analyzeCharacterIdiolectAndTriads(
  doc: PlotrDocumentState,
): CharacterIdiolectAndTriadReport {
  const utterancesBySpeaker = new Map<string, string[]>();
  const speakerCuts = new Map<string, Set<number>>();

  for (let cIdx = 0; cIdx < doc.cuts.length; cIdx += 1) {
    const cut = doc.cuts[cIdx]!;
    for (const dlg of cut.dialogues) {
      if (dlg.kind !== "speech") continue;
      const sp = dlg.speaker.trim();
      const tx = dlg.text.trim();
      if (!sp || !tx) continue;
      let list = utterancesBySpeaker.get(sp);
      if (!list) {
        list = [];
        utterancesBySpeaker.set(sp, list);
      }
      list.push(tx);
      let cSet = speakerCuts.get(sp);
      if (!cSet) {
        cSet = new Set<number>();
        speakerCuts.set(sp, cSet);
      }
      cSet.add(cIdx + 1);
    }
  }

  const speakers = [...utterancesBySpeaker.keys()];
  const m = speakers.length;
  if (m === 0) {
    return {
      profiles: [],
      voiceClonePairs: [],
      triads: [],
      balancedTriadCount: 0,
      unbalancedTensionTriadCount: 0,
      voiceSeparationScore: 100,
      summaryKo: "대사 화자가 없어 어투 지문 및 삼각 관계 진단을 생략했어요.",
    };
  }

  const feat = new Float64Array(m * IDIOLECT_DIMS);
  const rawMeta: Omit<CharacterIdiolectProfile, "distinctivenessPct">[] = [];

  for (let i = 0; i < m; i += 1) {
    const sp = speakers[i]!;
    const lines = utterancesBySpeaker.get(sp)!;
    const cnt = lines.length;
    let totalChars = 0;
    let honorific = 0;
    let question = 0;
    let exclaim = 0;
    let ellipsis = 0;
    let imperative = 0;
    let firstPerson = 0;
    const vocab = new Set<string>();
    let totalWords = 0;

    for (const line of lines) {
      const stripped = line.replace(/\s+/gu, "");
      totalChars += stripped.length;
      if (/(요|니다|시오|세요|죠)[.?!…"']*$/u.test(line)) honorific += 1;
      if (line.includes("?")) question += 1;
      if (line.includes("!")) exclaim += 1;
      if (/…|\.\.\./u.test(line)) ellipsis += 1;
      if (/(해라|하라|마라|비켜|멈춰|들어|말해)[.?!…"']*$/u.test(line)) imperative += 1;
      if (/\b(나|내|내가|저|제가)\b|(나는|내가|저는|제가)/u.test(line)) firstPerson += 1;

      const words = line.match(/[가-힣A-Za-z0-9]+/gu) ?? [];
      for (const w of words) {
        totalWords += 1;
        vocab.add(w);
      }
    }

    const meanChars = totalChars / cnt;
    const honRatio = honorific / cnt;
    const qRatio = question / cnt;
    const exRatio = exclaim / cnt;
    const elRatio = ellipsis / cnt;
    const impRatio = imperative / cnt;
    const fpRatio = firstPerson / cnt;
    const ttr = totalWords > 0 ? vocab.size / totalWords : 1;

    const base = i * IDIOLECT_DIMS;
    // 모든 차원을 [0..1] 스케일로 정규화해 특정 차원 편향을 막고 순수 화법 리듬 벡터를 형성
    feat[base] = Math.min(1, meanChars / 45);
    feat[base + 1] = honRatio;
    feat[base + 2] = qRatio;
    feat[base + 3] = exRatio;
    feat[base + 4] = elRatio;
    feat[base + 5] = impRatio;
    feat[base + 6] = fpRatio;
    feat[base + 7] = ttr;

    rawMeta.push({
      speaker: sp,
      utteranceCount: cnt,
      meanCharsPerLine: Number(meanChars.toFixed(1)),
      honorificRatio: Number(honRatio.toFixed(2)),
      interrogativeRatio: Number(qRatio.toFixed(2)),
      exclamatoryRatio: Number(exRatio.toFixed(2)),
      hesitationEllipsisRatio: Number(elRatio.toFixed(2)),
      imperativeRatio: Number(impRatio.toFixed(2)),
      lexicalDiversityTtr: Number(ttr.toFixed(2)),
    });
  }

  const maxSimPerSpeaker = new Float64Array(m);
  const voiceClonePairs: VoiceClonePairFinding[] = [];

  for (let i = 0; i < m; i += 1) {
    for (let j = i + 1; j < m; j += 1) {
      let dot = 0;
      let normA = 0;
      let normB = 0;
      const bA = i * IDIOLECT_DIMS;
      const bB = j * IDIOLECT_DIMS;
      for (let d = 0; d < IDIOLECT_DIMS; d += 1) {
        const va = feat[bA + d]!;
        const vb = feat[bB + d]!;
        dot += va * vb;
        normA += va * va;
        normB += vb * vb;
      }
      const denom = Math.sqrt(normA * normB);
      const sim = denom > 1e-9 ? Math.min(1, dot / denom) : 0;
      if (sim > maxSimPerSpeaker[i]!) maxSimPerSpeaker[i] = sim;
      if (sim > maxSimPerSpeaker[j]!) maxSimPerSpeaker[j] = sim;

      if (sim >= 0.94) {
        const cutsA = speakerCuts.get(speakers[i]!) ?? new Set<number>();
        const cutsB = speakerCuts.get(speakers[j]!) ?? new Set<number>();
        const shared: number[] = [];
        for (const cNum of cutsA) {
          if (cutsB.has(cNum)) shared.push(cNum);
        }
        const unionFallback = shared.length > 0 ? shared : [...new Set([...cutsA, ...cutsB])].sort((a, b) => a - b);
        voiceClonePairs.push({
          speakerA: speakers[i]!,
          speakerB: speakers[j]!,
          cosineSimilarity: Number(sim.toFixed(3)),
          collisionCutNumbers: unionFallback,
        });
      }
    }
  }

  const profiles: CharacterIdiolectProfile[] = rawMeta.map((meta, idx) => ({
    ...meta,
    distinctivenessPct:
      m <= 1 ? 100 : Math.max(5, Math.min(100, Math.round((1 - maxSimPerSpeaker[idx]! * 0.65) * 100))),
  }));

  // Heider 부호 삼각 균형(Signed Structural Balance) 계산
  const pairTexts = new Map<string, string[]>();
  for (const cut of doc.cuts) {
    const cutSpeakers = [...new Set(cut.dialogues.filter((d) => d.kind === "speech" && d.speaker.trim()).map((d) => d.speaker.trim()))];
    if (cutSpeakers.length < 2) continue;
    const allCutSpeech = cut.dialogues.map((d) => d.text);
    for (let a = 0; a < cutSpeakers.length; a += 1) {
      for (let b = a + 1; b < cutSpeakers.length; b += 1) {
        const [s1, s2] = [cutSpeakers[a]!, cutSpeakers[b]!].sort();
        const key = `${s1}::${s2}`;
        const cur = pairTexts.get(key) ?? [];
        cur.push(...allCutSpeech);
        pairTexts.set(key, cur);
      }
    }
  }

  const signOf = (a: string, b: string): 1 | -1 => {
    const [s1, s2] = [a, b].sort();
    const texts = pairTexts.get(`${s1}::${s2}`);
    if (!texts) {
      const merged = [...(utterancesBySpeaker.get(a) ?? []), ...(utterancesBySpeaker.get(b) ?? [])];
      return scoreEdgeSign(merged);
    }
    return scoreEdgeSign(texts);
  };

  const triads: HeiderSignedTriad[] = [];
  let balancedTriadCount = 0;
  let unbalancedTensionTriadCount = 0;
  const triadCap = Math.min(m, 6);

  for (let i = 0; i < triadCap; i += 1) {
    for (let j = i + 1; j < triadCap; j += 1) {
      for (let k = j + 1; k < triadCap; k += 1) {
        const a = speakers[i]!;
        const b = speakers[j]!;
        const c = speakers[k]!;
        const sAB = signOf(a, b);
        const sBC = signOf(b, c);
        const sCA = signOf(c, a);
        const prod = (sAB * sBC * sCA) as 1 | -1;
        const posCount = (sAB === 1 ? 1 : 0) + (sBC === 1 ? 1 : 0) + (sCA === 1 ? 1 : 0);

        let archetypeKo: string;
        if (prod === 1) {
          balancedTriadCount += 1;
          archetypeKo = posCount === 3 ? "3자 결속 동맹 (+,+,+)" : "공동의 적 연합 (+,-,-)";
        } else {
          unbalancedTensionTriadCount += 1;
          archetypeKo = posCount === 2 ? "삼각 분열·배신 긴장 (+,+,-)" : "3자 극한 대치 (-,-,-)";
        }

        triads.push({
          actors: [a, b, c],
          signs: [sAB, sBC, sCA],
          productSign: prod,
          archetypeKo,
        });
      }
    }
  }

  const separationRaw = 100 - voiceClonePairs.length * 18;
  const voiceSeparationScore = Math.max(20, Math.min(100, separationRaw));
  const summaryKo =
    voiceClonePairs.length > 0
      ? `유사 말투 중복 ${voiceClonePairs.length}쌍 · 불균형 삼각 갈등 ${unbalancedTensionTriadCount}개 · 변별도 ${voiceSeparationScore}점`
      : `화자 어투 변별 ${voiceSeparationScore}점 · 삼각 구도 ${triads.length}개(고긴장 ${unbalancedTensionTriadCount}개)`;

  return {
    profiles,
    voiceClonePairs,
    triads,
    balancedTriadCount,
    unbalancedTensionTriadCount,
    voiceSeparationScore,
    summaryKo,
  };
}

export interface VoiceDifferentiationResult {
  readonly nextDocument: PlotrDocumentState;
  readonly enrichedCutCount: number;
  readonly beforeReport: CharacterIdiolectAndTriadReport;
  readonly afterReport: CharacterIdiolectAndTriadReport;
}

const HABIT_CUE_POOL: readonly string[] = [
  "말끝을 삼키며 시선을 비스듬히 내리깐다",
  "손끝으로 소맷단을 고쳐 쥐며 단호하게 끊어 말한다",
  "반 박자 침묵을 둔 뒤 턱을 살짝 치켜들며 응수한다",
  "낮은 한숨과 함께 상체를 반보 기울여 압박한다",
];

/**
 * 대사 원문은 100% 보존하면서, 화법 코사인 유사도가 0.94 이상으로 겹치는 인물들이 등장하는 컷의
 * 연기 지문(`actionSummary`)에 인물 고유 호흡·제스처 대비 지문을 보강해 캐릭터 변별력을 높인다.
 */
export function differentiateCloneVoicesWithStageCues(
  doc: PlotrDocumentState,
): VoiceDifferentiationResult {
  const beforeReport = analyzeCharacterIdiolectAndTriads(doc);
  if (beforeReport.voiceClonePairs.length === 0) {
    return {
      nextDocument: doc,
      enrichedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const targetCutsByNum = new Map<number, string>();
  beforeReport.voiceClonePairs.forEach((pair, idx) => {
    const habit = HABIT_CUE_POOL[idx % HABIT_CUE_POOL.length]!;
    for (const cNum of pair.collisionCutNumbers) {
      if (!targetCutsByNum.has(cNum)) {
        targetCutsByNum.set(cNum, `[화법 대비 연기: ${pair.speakerB} — ${habit}]`);
      }
    }
  });

  let enrichedCutCount = 0;
  const nextCuts = doc.cuts.map((cut, idx) => {
    const cue = targetCutsByNum.get(idx + 1);
    if (!cue || cut.actionSummary.includes("화법 대비 연기:")) return cut;
    enrichedCutCount += 1;
    return {
      ...cut,
      actionSummary: `${cut.actionSummary.trim()} ${cue}`.trim(),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    enrichedCutCount,
    beforeReport,
    afterReport: analyzeCharacterIdiolectAndTriads(nextDocument),
  };
}

/**
 * 인물별 8차원 어투 지문과 Heider 부호 삼각 갈등 매트릭스를 탭 구분 `.tsv`로 직렬화한다.
 */
export function exportCastIdiolectAndTriadTsv(
  report: CharacterIdiolectAndTriadReport,
): string {
  const lines: string[] = [
    "Section\tActorOrTriad\tUtterancesOrSigns\tMeanChars\tHonorificRatio\tLexicalTTR\tDistinctivenessOrArchetype",
  ];
  for (const p of report.profiles) {
    lines.push(
      `IDIOLECT\t${p.speaker}\t${p.utteranceCount}\t${p.meanCharsPerLine}\t${p.honorificRatio}\t${p.lexicalDiversityTtr}\t${p.distinctivenessPct}%`,
    );
  }
  for (const tr of report.triads) {
    const signLabel = tr.signs.map((s) => (s === 1 ? "+" : "-")).join("/");
    lines.push(
      `HEIDER_TRIAD\t${tr.actors.join(" × ")}\t${signLabel} (prod=${tr.productSign > 0 ? "+1" : "-1"})\t-\t-\t-\t${tr.archetypeKo}`,
    );
  }
  return lines.join("\n");
}
