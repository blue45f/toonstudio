/**
 * 연속 대본(Scrivenings) 계량문체학(Stylometry) — 섀넌 어휘 엔트로피(H₁) & Herdan's C 어휘 다양도 ·
 * 35어절 슬라이딩 윈도우 근접 동어반복(Proximity Echo) 및 웹소설·웹툰 상투어(Cliché) 과밀 탐지기 ·
 * 캐릭터별 TF-IDF 고유 어휘 벡터 기반 대사 말투 변별력(Voice Distinctiveness) 감사 및
 * 대사 원문 100% 보존 + 자동 보관본(Snapshot) 기반 지문 상투어 다양화 엔진.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  createSceneSnapshot,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";

export interface ProximityEchoFinding {
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly stem: string;
  readonly repeatCount: number;
  readonly windowSpanTokens: number;
  readonly isStockCliche: boolean;
}

export interface CharacterVoiceBlurWarning {
  readonly characterA: string;
  readonly characterB: string;
  readonly lexicalCosineSimilarity: number;
  readonly messageKo: string;
}

export interface ScriveningsStylometryReport {
  readonly totalTokens: number;
  readonly uniqueStems: number;
  /** Herdan's C = ln(V) / ln(N) ∈ [0..1] — 0.72 이상이면 어휘 밀도 우수 */
  readonly herdansLexicalC: number;
  /** 섀넌 1차 어휘 엔트로피 (bits/token) */
  readonly shannonEntropyBits: number;
  readonly echoFindings: readonly ProximityEchoFinding[];
  readonly voiceBlurWarnings: readonly CharacterVoiceBlurWarning[];
  readonly actionableClicheSceneCount: number;
  readonly summaryKo: string;
}

const KOREAN_PARTICLE_SUFFIX =
  /(?:은|는|이|가|을|를|의|에|에서|으로|로|과|와|도|만|까지|부터|처럼|보다)$/u;

// 지문에서 짧은 간격으로 반복될 때 원고의 리듬을 단조롭게 만드는 대표 상투 부사·관용구와 대체 시각 표현 풀
const STAGE_CLICHE_ALTERNATIVES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  갑자기: ["예고도 없이", "찰나의 틈에", "숨 돌릴 겨를 없이"],
  순간: ["그 찰나", "숨이 멎을 만큼 짧은 사이", "시선이 맞닿자마자"],
  말없이: ["입술을 굳게 다문 채", "침묵을 삼키며", "낮은 숨만 고르며"],
  조용히: ["기척을 죽인 채", "발소리를 낮추어", "차분하게"],
  천천히: ["서두르지 않고", "한 박자 늦춘 호흡으로", "무게를 실어"],
});

const DIALOGUE_LINE_PATTERN = /^\s*(?:[^:\n]{1,20}\s*[:：]|["“‘'「『])/u;

function extractNormalizedStem(rawToken: string): string {
  const cleaned = rawToken.replace(/[^\p{L}\p{N}]+/gu, "").trim();
  if (cleaned.length <= 2) return cleaned;
  const stripped = cleaned.replace(KOREAN_PARTICLE_SUFFIX, "");
  return stripped.length >= 2 ? stripped : cleaned;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 장면 카드들의 지문·대사를 분석하여 Herdan's C 어휘 다양도, 섀넌 엔트로피,
 * 35어절 이내 근접 상투어/어간 반복, 등장인물 간 대사 어휘 중복(말투 겹침)을 산출한다.
 */
export function analyzeScriveningsStylometryAndEchoes(
  scenes: readonly ScriptSceneCard[],
): ScriveningsStylometryReport {
  if (scenes.length === 0) {
    return {
      totalTokens: 0,
      uniqueStems: 0,
      herdansLexicalC: 0,
      shannonEntropyBits: 0,
      echoFindings: [],
      voiceBlurWarnings: [],
      actionableClicheSceneCount: 0,
      summaryKo: "장면 본문이 입력되면 어휘 엔트로피와 근접 동어반복·인물 말투 변별력을 진단해요.",
    };
  }

  const globalFreq = new Map<string, number>();
  const speakerTermFreq = new Map<string, Map<string, number>>();
  let totalTokens = 0;

  const echoFindings: ProximityEchoFinding[] = [];
  const actionableScenes = new Set<string>();

  for (const scene of scenes) {
    const lines = scene.body.split(/\r?\n/u);
    const stageStems: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const speakerMatch = /^([^:\n"“‘]{1,18})\s*[:：]\s*(.+)$/u.exec(trimmed);
      if (speakerMatch) {
        const speaker = speakerMatch[1]!.trim();
        const utterance = speakerMatch[2]!;
        const bucket = speakerTermFreq.get(speaker) ?? new Map<string, number>();
        for (const tok of utterance.split(/\s+/u)) {
          const st = extractNormalizedStem(tok);
          if (st.length < 2) continue;
          totalTokens += 1;
          globalFreq.set(st, (globalFreq.get(st) ?? 0) + 1);
          bucket.set(st, (bucket.get(st) ?? 0) + 1);
        }
        speakerTermFreq.set(speaker, bucket);
      } else {
        const isQuoted = DIALOGUE_LINE_PATTERN.test(trimmed);
        for (const tok of trimmed.split(/\s+/u)) {
          const st = extractNormalizedStem(tok);
          if (st.length < 2) continue;
          totalTokens += 1;
          globalFreq.set(st, (globalFreq.get(st) ?? 0) + 1);
          if (!isQuoted) stageStems.push(st);
        }
      }
    }

    // 35어절 슬라이딩 윈도우 내 동일 지문 어간 3회 이상(상투 부사는 2회 이상) 근접 출현 탐지
    const lastPositions = new Map<string, number[]>();
    const reportedInScene = new Set<string>();

    stageStems.forEach((st, pos) => {
      const arr = lastPositions.get(st) ?? [];
      arr.push(pos);
      while (arr.length > 0 && pos - arr[0]! > 35) {
        arr.shift();
      }
      lastPositions.set(st, arr);

      const isCliche = Object.prototype.hasOwnProperty.call(STAGE_CLICHE_ALTERNATIVES, st);
      const threshold = isCliche ? 2 : 3;
      if (arr.length >= threshold && !reportedInScene.has(st)) {
        reportedInScene.add(st);
        if (isCliche) actionableScenes.add(scene.id);
        echoFindings.push({
          sceneId: scene.id,
          sceneTitle: scene.title,
          stem: st,
          repeatCount: arr.length,
          windowSpanTokens: pos - arr[0]! + 1,
          isStockCliche: isCliche,
        });
      }
    });
  }

  const uniqueStems = globalFreq.size;
  const herdansLexicalC =
    totalTokens > 1 && uniqueStems > 1
      ? round2(Math.log(uniqueStems) / Math.log(totalTokens))
      : 0;

  let entropy = 0;
  if (totalTokens > 0) {
    for (const cnt of globalFreq.values()) {
      const p = cnt / totalTokens;
      if (p > 0) entropy -= p * Math.log2(p);
    }
  }
  const shannonEntropyBits = round2(entropy);

  // 3어절 이상 발화한 주요 인물 간 TF-IDF 어휘 코사인 유사도 계산 (0.82 초과 시 말투 미분화 경고)
  const activeSpeakers = Array.from(speakerTermFreq.entries()).filter(([_, m]) => {
    let s = 0;
    for (const c of m.values()) s += c;
    return s >= 4;
  });

  const docFreq = new Map<string, number>();
  for (const [, m] of activeSpeakers) {
    for (const term of m.keys()) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const voiceBlurWarnings: CharacterVoiceBlurWarning[] = [];
  const nSpk = activeSpeakers.length;
  for (let i = 0; i < nSpk; i += 1) {
    for (let j = i + 1; j < nSpk; j += 1) {
      const [nameA, mapA] = activeSpeakers[i]!;
      const [nameB, mapB] = activeSpeakers[j]!;
      const vocab = new Set<string>([...mapA.keys(), ...mapB.keys()]);
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (const term of vocab) {
        const idf = Math.log(1 + nSpk / Math.max(1, docFreq.get(term) ?? 1));
        const wa = (mapA.get(term) ?? 0) * idf;
        const wb = (mapB.get(term) ?? 0) * idf;
        dot += wa * wb;
        normA += wa * wa;
        normB += wb * wb;
      }
      const sim = normA > 0 && normB > 0 ? dot / Math.sqrt(normA * normB) : 0;
      if (sim > 0.82) {
        voiceBlurWarnings.push({
          characterA: nameA,
          characterB: nameB,
          lexicalCosineSimilarity: round2(sim),
          messageKo: resolveJosa(`'${nameA}'과(와) '${nameB}'의 대사 어휘 분포가 ${Math.round(sim * 100)}% 유사해요. 고유 입버릇이나 어미를 차별화해 보세요.`),
        });
      }
    }
  }

  return {
    totalTokens,
    uniqueStems,
    herdansLexicalC,
    shannonEntropyBits,
    echoFindings,
    voiceBlurWarnings,
    actionableClicheSceneCount: actionableScenes.size,
    summaryKo: `어휘 다양도 C=${herdansLexicalC} · 엔트로피 ${shannonEntropyBits}bit · 근접 반복 ${echoFindings.length}건`,
  };
}

/**
 * 캐릭터 대사 줄(`화자: ...` 및 따옴표 대사)은 100% 원문 보존하고,
 * 지문에서 2회 이상 근접 반복된 상투 부사(`갑자기`, `순간`, `말없이` 등)의 2번째 이후 출현을
 * 구체적 시각 행동 표현으로 변주하며 변경 전 장면 스냅샷을 자동 보관한다.
 */
export function diversifyScriveningsProximityEchoes(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  nowIso = new Date().toISOString(),
): {
  readonly nextScenes: readonly ScriptSceneCard[];
  readonly nextSnapshots: readonly SceneSnapshotRecord[];
  readonly replacedCount: number;
  readonly changedSceneIds: readonly string[];
} {
  let replacedCount = 0;
  const changedSceneIds: string[] = [];
  const nextSnapshots = [...snapshots];

  const nextScenes = scenes.map((scene) => {
    const seenClicheCounts = new Map<string, number>();
    let sceneModified = false;

    const nextLines = scene.body.split(/\r?\n/u).map((line) => {
      if (DIALOGUE_LINE_PATTERN.test(line.trim())) {
        return line;
      }
      let updatedLine = line;
      for (const [cliche, alts] of Object.entries(STAGE_CLICHE_ALTERNATIVES)) {
        const regex = new RegExp(`(^|\\s)(${cliche})(?=\\s|[,.!…]|$)`, "gu");
        updatedLine = updatedLine.replace(regex, (full, prefix: string, word: string) => {
          const prevCnt = seenClicheCounts.get(word) ?? 0;
          seenClicheCounts.set(word, prevCnt + 1);
          if (prevCnt === 0) return full;
          sceneModified = true;
          replacedCount += 1;
          const alt = alts[(prevCnt - 1) % alts.length]!;
          return `${prefix}${alt}`;
        });
      }
      return updatedLine;
    });

    if (!sceneModified) return scene;
    changedSceneIds.push(scene.id);
    const backup = createSceneSnapshot(scene, "상투어 변주 전 자동 보관", nowIso);
    nextSnapshots.unshift(backup);
    return {
      ...scene,
      body: nextLines.join("\n"),
    };
  });

  return {
    nextScenes,
    nextSnapshots,
    replacedCount,
    changedSceneIds,
  };
}
