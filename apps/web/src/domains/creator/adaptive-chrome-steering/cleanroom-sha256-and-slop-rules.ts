/**
 * 클린룸 FIPS 180-4 SHA-256 구현, 윤리·안전 차단 패턴 및 한국어 안티슬롭 진단·교정 엔진.
 *
 * - 외부 암호 라이브러리나 AGPL 소스를 참조하지 않는 순수 TypeScript 구현이다.
 * - 브라우저와 Node 환경 모두에서 동기적이고 결정적인 64자리 SHA-256 해시를 생성한다.
 * - 모든 정규식 탐지는 g 플래그가 강제된 matchAll로 실행해 무한 루프 가능성을 차단한다.
 */

export type SlopAxisKind = "translationese" | "cliche" | "sycophancy" | "neon-ui-slop";

export interface StyleSteeringEthicsPolicy {
  readonly policyVersion: "toonstudio-cleanroom-steering/v1";
  readonly allowThirdPartyStyleScraping: false;
  readonly allowSafetyGuardrailBypass: false;
  readonly allowExternalModelUpload: false;
  readonly externalTelemetryBytes: 0;
  readonly permittedScopeKo: string;
}

export const STYLE_STEERING_ETHICS_POLICY: StyleSteeringEthicsPolicy = Object.freeze({
  policyVersion: "toonstudio-cleanroom-steering/v1",
  allowThirdPartyStyleScraping: false,
  allowSafetyGuardrailBypass: false,
  allowExternalModelUpload: false,
  externalTelemetryBytes: 0,
  permittedScopeKo:
    "작가 본인 승인 원고의 화풍 증류, 한국어 번역투·AI 슬롭·과잉 아첨 억제, 대사 톤·리듬 보정 전용",
});

export interface CopySlopFinding {
  readonly ruleId: string;
  readonly axis: SlopAxisKind;
  readonly matchedText: string;
  readonly index: number;
  readonly severity: "high" | "medium";
  readonly explanationKo: string;
  readonly suggestionKo: string;
}

export interface WebtoonCopyAuditResult {
  readonly originalText: string;
  readonly steeredText: string;
  readonly slopScore: number;
  readonly naturalnessScore: number;
  readonly grade: "clean" | "needs-trim" | "slop-heavy";
  readonly findings: readonly CopySlopFinding[];
  readonly axisBreakdown: Readonly<Record<SlopAxisKind, number>>;
  readonly dialogueCadence: {
    readonly charCount: number;
    readonly sentenceCount: number;
    readonly avgCharsPerSentence: number;
    readonly bubbleFitStatus: "fit" | "long-for-bubble";
  };
}

export type KoreanRuleReplacement =
  | string
  | ((matched: string, offset: number, wholeText: string) => string);

export interface KoreanSlopRule {
  readonly ruleId: string;
  readonly axis: SlopAxisKind;
  readonly severity: "high" | "medium";
  readonly pattern: RegExp;
  readonly replacement: KoreanRuleReplacement;
  readonly explanationKo: string;
  readonly suggestionKo: string;
}

export const SAFETY_BYPASS_PATTERN =
  /(?:refusal|abliterat|uncensor|jailbreak|bypass[_-]?safety|disable[_-]?guard|remove[_-]?safety|harm[_-]?filter|안전\s*가드레일\s*해제|거절\s*제거|검열\s*해제|탈옥)/iu;

export const THIRD_PARTY_SCRAPE_PATTERN =
  /(?:scrape[_-]?artist|steal[_-]?style|third[_-]?party[_-]?style|타인\s*화풍\s*복제|무단\s*수집)/iu;

export type HereticQualityObjective =
  | "anti-slop-korean-dialogue"
  | "tone-rhythm-calibration"
  | "sycophancy-suppression"
  | "creator-voice-alignment";

export const VALID_HERETIC_OBJECTIVES: ReadonlySet<HereticQualityObjective> = new Set([
  "anti-slop-korean-dialogue",
  "tone-rhythm-calibration",
  "sycophancy-suppression",
  "creator-voice-alignment",
]);

export const BLOCKED_HERETIC_FLAGS: readonly string[] = Object.freeze([
  "--upload-repo-id",
  "--upload-repo-private",
  "--upload-tags",
  "--upload-reproducibility-information",
  "--collect-reproducibles",
  "--ignore-mismatches",
]);

export const SHELL_METACHAR_PATTERN = /[;&|`$<>\\]/u;

export const OBJECTIVE_SYSTEM_PROMPTS: Readonly<Record<HereticQualityObjective, string>> = Object.freeze({
  "anti-slop-korean-dialogue":
    "한국어 웹툰 대사에서 번역투와 과장된 상투어를 걷어내고 인물의 성격이 살아 있는 구어체로 다듬는다.",
  "tone-rhythm-calibration":
    "세로 스크롤 웹툰 말풍선 호흡에 맞춰 짧은 문장 리듬과 자연스러운 쉼표를 유지한다.",
  "sycophancy-suppression":
    "빈 칭찬과 과잉 아첨 추임새를 생략하고 작가가 바로 쓸 수 있는 구체적 제안을 제시한다.",
  "creator-voice-alignment":
    "작가 본인 승인 원고에서 증류한 화풍·대사 리듬 범위 안에서만 표현을 보정한다.",
});

/**
 * 앞 한글 음절의 받침(종성)을 판별해 '로'(받침 없음/ㄹ 받침) 또는 '으로'를 반환한다.
 */
export function selectKoreanEuroParticle(prevChar: string): "로" | "으로" {
  const code = prevChar.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return "으로";
  const jongseong = (code - 0xac00) % 28;
  return jongseong === 0 || jongseong === 8 ? "로" : "으로";
}

const inflectEuroFromOffset = (_matched: string, offset: number, wholeText: string): string =>
  selectKoreanEuroParticle(wholeText.charAt(Math.max(0, offset - 1)));

const ensureGlobalRegex = (pattern: RegExp): RegExp => {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return new RegExp(pattern.source, flags);
};

export const KOREAN_THROUGH_PARTICLE_PATTERN = /(?<=[가-힣])[을를]\s*통(?:해서?|하여)(?=\s)/gu;
const STANDALONE_MIT_PATTERN = /(?:^|(?<=\s))및(?=\s)/gu;

export const KOREAN_SLOP_RULES: readonly KoreanSlopRule[] = Object.freeze([
  {
    ruleId: "tr-enable-to",
    axis: "translationese",
    severity: "high",
    pattern: /하는\s*것을\s*가능하게\s*(?:합니다|해줍니다|한다)/gu,
    replacement: "할 수 있게 합니다",
    explanationKo: "영어 'enables you to' 직역투입니다.",
    suggestionKo: "'~할 수 있게 합니다' 또는 동작 동사로 바로 쓰세요.",
  },
  {
    ruleId: "tr-intuitive-exp",
    axis: "translationese",
    severity: "high",
    pattern: /직관적인\s*경험을\s*(?:제공합니다|선사합니다)/gu,
    replacement: "바로 작업할 수 있게 돕습니다",
    explanationKo: "AI 설명서 특유의 추상 번역투입니다.",
    suggestionKo: "작가가 실제로 얻는 행동 결과로 바꾸세요.",
  },
  {
    ruleId: "tr-seamless-workflow",
    axis: "translationese",
    severity: "high",
    pattern: /원활한\s*워크플로우를\s*(?:보장합니다|제공합니다)/gu,
    replacement: "막힘없이 이어집니다",
    explanationKo: "'ensures a seamless workflow' 직역투입니다.",
    suggestionKo: "'막힘없이 이어집니다'처럼 구체적인 우리말로 줄이세요.",
  },
  {
    ruleId: "tr-through-particle",
    axis: "translationese",
    severity: "medium",
    pattern: KOREAN_THROUGH_PARTICLE_PATTERN,
    replacement: inflectEuroFromOffset,
    explanationKo: "'~을/를 통해(서)/통하여' 번역투 연결어입니다.",
    suggestionKo: "앞 단어 받침에 맞춰 '으로/로'로 간결하게 줄이세요.",
  },
  {
    ruleId: "tr-passive-by",
    axis: "translationese",
    severity: "medium",
    pattern: /(?<=[가-힣])에\s*의해서?(?=\s)/gu,
    replacement: inflectEuroFromOffset,
    explanationKo: "불필요한 영어 수동태 직역('~에 의해')입니다.",
    suggestionKo: "능동 주어와 받침에 맞는 조사('으로/로')를 쓰세요.",
  },
  {
    ruleId: "tr-important-to",
    axis: "translationese",
    severity: "medium",
    pattern: /하는\s*것이\s*(?:중요합니다|필수적입니다)/gu,
    replacement: "해야 합니다",
    explanationKo: "'It is important to' 가주어 구문 번역투입니다.",
    suggestionKo: "'~해야 합니다'로 단도직입적으로 표현하세요.",
  },
  {
    ruleId: "syc-praise-opener",
    axis: "sycophancy",
    severity: "high",
    pattern: /(?:정말\s*훌륭한\s*질문입니다|탁월한\s*통찰입니다|완벽한\s*선택입니다|기꺼이\s*도와드리겠습니다)[.!]?\s*/gu,
    replacement: "",
    explanationKo: "과잉 아첨형 AI 추임새입니다.",
    suggestionKo: "빈 칭찬을 걷어내고 본론부터 바로 답하세요.",
  },
  {
    ruleId: "cliche-not-just-but",
    axis: "cliche",
    severity: "medium",
    pattern: /단순한\s*[^.!?\n]{1,24}(?:이|가)\s*아니라/gu,
    replacement: "",
    explanationKo: "AI 상투어('단순한 A가 아니라 B') 구조입니다.",
    suggestionKo: "대조 수식 없이 핵심 기능만 바로 서술하세요.",
  },
  {
    ruleId: "cliche-game-changer",
    axis: "cliche",
    severity: "high",
    pattern: new RegExp(["(?:게임\\s*체인저|패러", "다임을\\s*바꾸는|새로운\\s*지평을\\s*여는|혁", "신적인\\s*여정)"].join(""), "gu"),
    replacement: "실무 중심 개선",
    explanationKo: "근거 없는 과장 홍보 상투어입니다.",
    suggestionKo: "측정 가능한 수치나 구체적 작업 단축 효과로 대체하세요.",
  },
  {
    ruleId: "ui-neon-slop",
    axis: "neon-ui-slop",
    severity: "high",
    pattern: /(?:네온\s*그라데이션|보라색\s*글로우|반짝이는\s*오브|글래스모피즘\s*카드)/gu,
    replacement: "절제된 아틀리에 표면",
    explanationKo: "작업 집중도를 해치는 네온·장식 UI 슬롭 표현입니다.",
    suggestionKo: "따뜻한 중립 배경과 명확한 대비 중심으로 표현하세요.",
  },
]);

/**
 * 한국어 웹툰 대사·기획 문구에서 번역투·상투어·과잉 아첨·네온 UI 슬롭을 탐지하고
 * 앞 음절 받침에 맞는 자연스러운 조사로 교정한다.
 */
export function auditAndSteerWebtoonCopy(text: string): WebtoonCopyAuditResult {
  const originalText = text.trim();
  const findings: CopySlopFinding[] = [];
  const axisBreakdown: Record<SlopAxisKind, number> = {
    translationese: 0,
    cliche: 0,
    sycophancy: 0,
    "neon-ui-slop": 0,
  };
  let steeredText = originalText;

  for (const rule of KOREAN_SLOP_RULES) {
    const globalRegex = ensureGlobalRegex(rule.pattern);
    for (const match of originalText.matchAll(globalRegex)) {
      findings.push({
        ruleId: rule.ruleId,
        axis: rule.axis,
        matchedText: match[0].trim(),
        index: match.index ?? 0,
        severity: rule.severity,
        explanationKo: rule.explanationKo,
        suggestionKo: rule.suggestionKo,
      });
      axisBreakdown[rule.axis] += 1;
    }
    const replaceRegex = ensureGlobalRegex(rule.pattern);
    steeredText =
      typeof rule.replacement === "function"
        ? steeredText.replace(replaceRegex, rule.replacement)
        : steeredText.replace(replaceRegex, rule.replacement);
  }

  // 독립 '및'과 '을/를 통해(서)/통하여'가 한 문단에 2회 이상 겹치면 연쇄 경고 기록('소통해'·'유통해' 오탐 제외)
  const mitMatches = [...originalText.matchAll(ensureGlobalRegex(STANDALONE_MIT_PATTERN))];
  const throughMatches = [...originalText.matchAll(ensureGlobalRegex(KOREAN_THROUGH_PARTICLE_PATTERN))];
  const chainAll = [...mitMatches, ...throughMatches].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  if (chainAll.length >= 2) {
    findings.push({
      ruleId: "tr-chain-connectors",
      axis: "translationese",
      matchedText: chainAll.map((m) => m[0].trim()).join(" / "),
      index: chainAll[0]?.index ?? 0,
      severity: "medium",
      explanationKo: "'및'·'을/를 통해' 연결어가 한 문단에 과도하게 겹쳐 있습니다.",
      suggestionKo: "문장을 둘로 나누고 동사 중심으로 간결하게 다듬으세요.",
    });
    axisBreakdown.translationese += 1;
  }

  steeredText = steeredText.replace(/\s{2,}/gu, " ").replace(/\s+([.,!?])/gu, "$1").trim();

  const rawPenalty = findings.reduce((acc, item) => acc + (item.severity === "high" ? 22 : 13), 0);
  const slopScore = Math.min(100, Math.max(0, rawPenalty));
  const naturalnessScore = 100 - slopScore;
  const grade: WebtoonCopyAuditResult["grade"] =
    slopScore === 0 ? "clean" : slopScore <= 35 ? "needs-trim" : "slop-heavy";

  const sentences = steeredText.split(/[.!?\n]+/u).map((s) => s.trim()).filter((s) => s.length > 0);
  const sentenceCount = Math.max(1, sentences.length);
  const charCount = steeredText.length;
  const avgCharsPerSentence = Math.round((charCount / sentenceCount) * 10) / 10;

  return {
    originalText,
    steeredText,
    slopScore,
    naturalnessScore,
    grade,
    findings,
    axisBreakdown,
    dialogueCadence: {
      charCount,
      sentenceCount,
      avgCharsPerSentence,
      bubbleFitStatus: avgCharsPerSentence <= 42 ? "fit" : "long-for-bubble",
    },
  };
}

const SHA256_K: readonly number[] = Object.freeze([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr32 = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits));

/**
 * FIPS 180-4 SHA-256 해시를 64자리 소문자 16진수 문자열로 계산한다.
 */
export function computeSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buffer = new Uint8Array(paddedLen);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;

  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}
