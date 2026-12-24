/**
 * Korean Editorial 3-Stage Engine:
 * Stage 1) AI-Tell & Translationese Audit (KatFishNet C-11, im-not-ai S1/S2, MTPE, Grade A~D, LOCK & <=30% Guard)
 * Stage 2) Standard Korean Orthography & Acronym Josa Harmony (국립국어원 한글 맞춤법 · 영문 약어 발음 조사 호응)
 * Stage 3) Cross-Document Terminology, Register & Date Consistency Inspector (다수결·표준어 단일화)
 */

import type { WritingPolishDocument } from "./studio-writing-polish";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type KoreanNaturalnessGrade = "A" | "B" | "C" | "D";
export type HumanizerSignalSeverity = "S1" | "S2";
export type OrthographyConfidence = "definite" | "recommended";

export interface SpanGroundedHumanizerEdit {
  readonly code: string;
  readonly severity: HumanizerSignalSeverity;
  readonly categoryLabelKo: string;
  readonly beforeSnippet: string;
  readonly afterSnippet: string;
  readonly reasonKo: string;
}

export interface DocumentHumanizerAuditReport {
  readonly documentId: string;
  readonly documentLabel: string;
  readonly skippedDialogueGenre: boolean;
  readonly grade: KoreanNaturalnessGrade;
  readonly s1Count: number;
  readonly s2Count: number;
  readonly estimatedTokenChangePct: number;
  readonly overEditBlocked: boolean;
  readonly lockTokens: readonly string[];
  readonly lockTokensVerified: boolean;
  readonly edits: readonly SpanGroundedHumanizerEdit[];
  readonly warningsKo: readonly string[];
  readonly humanizedText: string;
}

export interface KoreanOrthographyIssue {
  readonly code: string;
  readonly confidence: OrthographyConfidence;
  readonly beforeSnippet: string;
  readonly afterSnippet: string;
  readonly ruleBasisKo: string;
}

export interface DocumentOrthographyReport {
  readonly documentId: string;
  readonly documentLabel: string;
  readonly issues: readonly KoreanOrthographyIssue[];
  readonly correctedText: string;
}

export interface TerminologyDriftItem {
  readonly conceptLabelKo: string;
  readonly recommendedTerm: string;
  readonly rationaleKo: string;
  readonly countsByVariant: Readonly<Record<string, number>>;
  readonly totalOccurrences: number;
}

export interface DocumentRegisterMixWarning {
  readonly documentId: string;
  readonly documentLabel: string;
  readonly detectedRegistersKo: readonly string[];
}

export interface KoreanStyleConsistencyReport {
  readonly terminologyDrifts: readonly TerminologyDriftItem[];
  readonly registerMixWarnings: readonly DocumentRegisterMixWarning[];
  readonly dateFormatsDetected: readonly string[];
  readonly hasDateDrift: boolean;
  readonly isClean: boolean;
}

const BULLET_LINE_RE = /^\s*(?:[-*□■•]|\d+\.|[가-하]\.|\(\d+\))\s+/u;

/**
 * 추출된 LOCK 보존 항목: 큰따옴표 인용구, URL, 변수 플레이스홀더({{user}}, %s), 통화(₩/$), 날짜, 수치+단위.
 */
export function extractPreservedLockTokens(text: string): readonly string[] {
  const patterns = [
    /"[^"\n]{2,120}"/gu,
    /https?:\/\/[^\s)"']+/giu,
    /\{\{?[A-Za-z0-9_.-]+\}?\}|%[sdf]/gu,
    /[₩$€¥]\s*\d[\d,.]*/gu,
    /\d{4}[-./]\d{1,2}[-./]\d{1,2}\.?|\d{4}년\s*\d{1,2}월\s*\d{1,2}일/gu,
    /\d+(?:[.,]\d+)?\s*(?:%|컷|화|페이지|명|원|억|만|시간|분|초|배|건|px|pt)/gu,
  ];
  const found: string[] = [];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      if (m[0]) found.push(m[0]);
    }
  }
  return Object.freeze(found);
}

export function verifyLockTokensPreserved(
  originalText: string,
  candidateText: string,
): { readonly preserved: boolean; readonly lockTokens: readonly string[] } {
  const lockTokens = extractPreservedLockTokens(originalText);
  const preserved = lockTokens.every((token) => candidateText.includes(token));
  return { preserved, lockTokens };
}

function maskQuotesAndPlaceholders(text: string): {
  readonly masked: string;
  readonly restore: (input: string) => string;
} {
  const vault: string[] = [];
  const masked = text.replace(
    /"[^"\n]*"|https?:\/\/[^\s)"']+|\{\{?[A-Za-z0-9_.-]+\}?\}|`[^`\n]+`/gu,
    (match) => {
      const idx = vault.length;
      vault.push(match);
      return `\uE100LOCK${idx}\uE101`;
    },
  );
  const restore = (input: string): string =>
    input.replace(/\uE100LOCK(\d+)\uE101/gu, (_all, rawIdx: string) => vault[Number(rawIdx)] ?? _all);
  return { masked, restore };
}

interface HumanizerRuleSpec {
  readonly code: string;
  readonly severity: HumanizerSignalSeverity;
  readonly categoryLabelKo: string;
  readonly pattern: RegExp;
  readonly replacement: string;
  readonly reasonKo: string;
}

/**
 * 교정 순서: D(관용·결산구) -> A(번역투 경동사·수동태·이중조사) -> MTPE(과잉 경어) -> C(연결어미 뒤 쉼표).
 */
const SPAN_HUMANIZER_RULES: readonly HumanizerRuleSpec[] = [
  {
    code: "D-1",
    severity: "S1",
    categoryLabelKo: "AI 결산 상투어",
    pattern: /^(?:결론적으로|요약하자면|요약하면)[,\s]+/gmu,
    replacement: "",
    reasonKo: "기계적인 결산 표지('결론적으로/요약하자면')를 덜어내고 핵심 문장으로 바로 들어갑니다.",
  },
  {
    code: "D-8",
    severity: "S1",
    categoryLabelKo: "분열문 상투 구조",
    pattern: /중요한\s+것은\s+([^.!?\n]{3,42})라는\s+점이다/gu,
    replacement: "핵심은 $1이다",
    reasonKo: "'중요한 것은 ~라는 점이다' 번역투 분열문을 간결한 평서문으로 줄입니다.",
  },
  {
    code: "A-7",
    severity: "S1",
    categoryLabelKo: "경동사 직역투",
    pattern: /결정을\s+내렸(다|습니다|어요|고|며|지만|는데|던)/gu,
    replacement: "결정했$1",
    reasonKo: "영어 make a decision 직역('결정을 내렸다')을 한국어 단일 동사('결정했다')로 환원합니다.",
  },
  {
    code: "A-7B",
    severity: "S1",
    categoryLabelKo: "소유 경동사 직역투",
    pattern: /경쟁력을\s+가지고\s+있(다|습니다|어요|고|며)/gu,
    replacement: "경쟁력이 있$1",
    reasonKo: "'경쟁력을 가지고 있다' 직역 구문을 자연스러운 '경쟁력이 있다'로 다듬습니다.",
  },
  {
    code: "A-8",
    severity: "S1",
    categoryLabelKo: "이중 피동",
    pattern: /(기대|배포|적용)되어(진다|졌다)/gu,
    replacement: "$1된",
    reasonKo: "피동이 겹친 어색한 이중 피동을 단일 피동으로 정리합니다.",
  },
  {
    code: "A-9",
    severity: "S2",
    categoryLabelKo: "~에 의해 수동태",
    pattern: /([가-힣A-Za-z0-9]+)에\s+의해\s+생성된/gu,
    replacement: "$1에서 만든",
    reasonKo: "번역투 수동태('~에 의해 생성된')를 자연스러운 한국어 능동·출처 구문으로 바꿉니다.",
  },
  {
    code: "A-19",
    severity: "S2",
    categoryLabelKo: "번역투 이중 조사",
    pattern: /([가-힣]{2,12})에서의\s+/gu,
    replacement: "$1에서 ",
    reasonKo: "번역투 이중 조사('-에서의')를 단일 부사격 조사('-에서')로 정리합니다.",
  },
  {
    code: "MTPE-8",
    severity: "S2",
    categoryLabelKo: "과잉 이중 높임",
    pattern: /보내주실\s+수\s+있으신가요/gu,
    replacement: "보내주실 수 있을까요",
    reasonKo: "사물·가능성에 붙은 과잉 높임('있으신가요')을 자연스러운 경어('있을까요')로 다듬습니다.",
  },
  {
    code: "C-11",
    severity: "S1",
    categoryLabelKo: "연결어미 뒤 영어식 쉼표",
    pattern: /([가-힣]{1,12}(?:고|며|면서)),\s+/gu,
    replacement: "$1 ",
    reasonKo: "짧은 연결어미(-고/-며/-면서) 직후의 번역투 쉼표를 덜어내 호흡을 자연스럽게 잇습니다.",
  },
];

function lcsLengthBounded(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return 0;
  let prev = new Uint16Array(m + 1);
  let curr = new Uint16Array(m + 1);
  for (let i = 1; i <= n; i += 1) {
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j += 1) {
      curr[j] = ca === b.charCodeAt(j - 1) ? (prev[j - 1] ?? 0) + 1 : Math.max(prev[j] ?? 0, curr[j - 1] ?? 0);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }
  return prev[m] ?? 0;
}

/**
 * 한국어 교착어 형태소 특성을 반영해 줄 단위 비공백 음절 LCS 변화율(%)을 계산한다.
 */
function computeSemanticChangePct(original: string, updated: string): number {
  if (original === updated) return 0;
  const origLines = original.split("\n");
  const nextLines = updated.split("\n");
  const maxLines = Math.max(origLines.length, nextLines.length);
  let totalOrig = 0;
  let totalShared = 0;
  for (let idx = 0; idx < maxLines; idx += 1) {
    const a = (origLines[idx] ?? "").replace(/\s+/gu, "").slice(0, 400);
    const b = (nextLines[idx] ?? "").replace(/\s+/gu, "").slice(0, 400);
    totalOrig += a.length;
    totalShared += lcsLengthBounded(a, b);
  }
  if (totalOrig === 0) return 0;
  return Math.min(100, Math.max(0, Math.round(((totalOrig - totalShared) / totalOrig) * 100)));
}

export function auditKoreanAiAndTranslationese(
  doc: WritingPolishDocument,
): DocumentHumanizerAuditReport {
  if (doc.kind === "dialogue") {
    const lockCheck = verifyLockTokensPreserved(doc.text, doc.text);
    return Object.freeze({
      documentId: doc.id,
      documentLabel: doc.label,
      skippedDialogueGenre: true,
      grade: "A",
      s1Count: 0,
      s2Count: 0,
      estimatedTokenChangePct: 0,
      overEditBlocked: false,
      lockTokens: lockCheck.lockTokens,
      lockTokensVerified: true,
      edits: Object.freeze([]),
      warningsKo: Object.freeze([]),
      humanizedText: doc.text,
    });
  }

  const lines = doc.text.split("\n");
  const edits: SpanGroundedHumanizerEdit[] = [];
  const transformedLines = lines.map((line) => {
    if (BULLET_LINE_RE.test(line)) return line;
    const { masked, restore } = maskQuotesAndPlaceholders(line);
    let current = masked;
    for (const rule of SPAN_HUMANIZER_RULES) {
      if (rule.code === "A-8") {
        const a8Re = /(기대|배포|적용)되어(진다|졌다)/gu;
        const m = a8Re.exec(current);
        if (!m) continue;
        a8Re.lastIndex = 0;
        const next = current.replace(a8Re, (_all, stem: string, tail: string) =>
          tail === "졌다" ? `${stem}되었다` : `${stem}된다`,
        );
        if (next !== current) {
          const afterWord = m[2] === "졌다" ? `${m[1]}되었다` : `${m[1]}된다`;
          edits.push(
            Object.freeze({
              code: rule.code,
              severity: rule.severity,
              categoryLabelKo: rule.categoryLabelKo,
              beforeSnippet: restore(m[0]).trim(),
              afterSnippet: afterWord,
              reasonKo: rule.reasonKo,
            }),
          );
          current = next;
        }
        continue;
      }

      rule.pattern.lastIndex = 0;
      const match = rule.pattern.exec(current);
      if (!match) continue;
      rule.pattern.lastIndex = 0;
      const next = current.replace(rule.pattern, rule.replacement);
      if (next !== current) {
        rule.pattern.lastIndex = 0;
        const snippetReplaced = restore(match[0].replace(rule.pattern, rule.replacement)).trim();
        edits.push(
          Object.freeze({
            code: rule.code,
            severity: rule.severity,
            categoryLabelKo: rule.categoryLabelKo,
            beforeSnippet: restore(match[0]).trim(),
            afterSnippet: snippetReplaced || "(삭제)",
            reasonKo: rule.reasonKo,
          }),
        );
        current = next;
      }
    }
    return restore(current);
  });

  const candidateText = transformedLines.join("\n");
  const warnings: string[] = [];

  const negParallelMatches = doc.text.match(/(?:단순한|단순히)\s+[^.!?\n]{1,25}(?:이|가)\s+아니라/gu) ?? [];
  if (negParallelMatches.length >= 2) {
    warnings.push(
      `[C-8 부정 대구 반복 ${negParallelMatches.length}회] '단순한 A가 아니라 B' 구문은 문서당 1회만 남기고 나머지는 평서문으로 푸는 것을 권장해요.`,
    );
  }

  const plainSentences = doc.text
    .split(/(?<=[.?!])\s+|\n+/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && !BULLET_LINE_RE.test(s));
  let consecutiveDa = 0;
  let maxConsecutiveDa = 0;
  for (const s of plainSentences) {
    if (/다\.$/u.test(s)) {
      consecutiveDa += 1;
      if (consecutiveDa > maxConsecutiveDa) maxConsecutiveDa = consecutiveDa;
    } else {
      consecutiveDa = 0;
    }
  }
  if (maxConsecutiveDa >= 4) {
    warnings.push(
      `[E-2 동일 종결 ${maxConsecutiveDa}연속] '~다.' 종결이 ${maxConsecutiveDa}문장 연속되어 리듬이 단조로워요. 연결문이나 명사절 호흡을 1곳 섞어 보세요.`,
    );
  }

  const s1Count = edits.filter((e) => e.severity === "S1").length + (negParallelMatches.length >= 2 ? 1 : 0);
  const s2Count = edits.filter((e) => e.severity === "S2").length + (maxConsecutiveDa >= 4 ? 1 : 0);

  const lockVerification = verifyLockTokensPreserved(doc.text, candidateText);
  const estimatedTokenChangePct = computeSemanticChangePct(doc.text, candidateText);
  const overEditBlocked = estimatedTokenChangePct > 30 || !lockVerification.preserved;

  const safeFinalText = overEditBlocked ? doc.text : candidateText;
  const grade: KoreanNaturalnessGrade = overEditBlocked
    ? "D"
    : s1Count === 0 && s2Count <= 2
      ? "A"
      : s1Count <= 1 && s2Count <= 4
        ? "B"
        : "C";

  return Object.freeze({
    documentId: doc.id,
    documentLabel: doc.label,
    skippedDialogueGenre: false,
    grade,
    s1Count,
    s2Count,
    estimatedTokenChangePct,
    overEditBlocked,
    lockTokens: lockVerification.lockTokens,
    lockTokensVerified: lockVerification.preserved,
    edits: Object.freeze(edits),
    warningsKo: Object.freeze(warnings),
    humanizedText: safeFinalText,
  });
}

// ── Stage 2: 국립국어원 어문 규정 · 영문 약어 발음 조사 호응 교열 ──────────────

const VOWEL_JOSA_MAP: Readonly<Record<string, string>> = { 이: "가", 을: "를", 은: "는" };
const CONSONANT_JOSA_MAP: Readonly<Record<string, string>> = { 가: "이", 를: "을", 는: "은" };

interface OrthographyStaticRule {
  readonly code: string;
  readonly confidence: OrthographyConfidence;
  readonly pattern: RegExp;
  readonly replacement: string;
  readonly ruleBasisKo: string;
}

const ORTHOGRAPHY_STATIC_RULES: readonly OrthographyStaticRule[] = [
  {
    code: "G-35A",
    confidence: "definite",
    pattern: /(?<![가-힣])되요(?![가-힣])/gu,
    replacement: "돼요",
    ruleBasisKo: "한글 맞춤법 제35항: '되어요'의 준말은 '돼요'로 적습니다.",
  },
  {
    code: "G-35B",
    confidence: "definite",
    pattern: /안\s*되서/gu,
    replacement: "안 돼서",
    ruleBasisKo: "한글 맞춤법 제35항: 부정 부사 '안'을 띄어 쓰고 '되어서'는 '돼서'로 적습니다.",
  },
  {
    code: "G-27",
    confidence: "definite",
    pattern: /(?<![가-힣])몇일(?![가-힣])/gu,
    replacement: "며칠",
    ruleBasisKo: "한글 맞춤법 제27항 붙임2: 날 수를 묻거나 나타낼 때는 항상 '며칠'로 적습니다.",
  },
  {
    code: "G-51",
    confidence: "definite",
    pattern: /일일히/gu,
    replacement: "일일이",
    ruleBasisKo: "한글 맞춤법 제51항: 첩어 또는 준첩어 명사 뒤에는 '-이'로 적습니다.",
  },
  {
    code: "G-STD",
    confidence: "definite",
    pattern: /설레임/gu,
    replacement: "설렘",
    ruleBasisKo: "표준어 규정: 동사 '설레다'의 명사형은 '설렘'이 표준어입니다.",
  },
  {
    code: "G-11A",
    confidence: "definite",
    pattern: /성공율/gu,
    replacement: "성공률",
    ruleBasisKo: "한글 맞춤법 제11항: 'ㄴ' 이외의 받침('ㅇ') 뒤에서는 '률'로 적습니다.",
  },
  {
    code: "G-11B",
    confidence: "definite",
    pattern: /백분률/gu,
    replacement: "백분율",
    ruleBasisKo: "한글 맞춤법 제11항: 'ㄴ' 받침 뒤에서는 두음 법칙에 따라 '율'로 적습니다.",
  },
];

export function inspectKoreanOrthography(doc: WritingPolishDocument): DocumentOrthographyReport {
  const { masked, restore } = maskQuotesAndPlaceholders(doc.text);
  let current = masked;
  const issues: KoreanOrthographyIssue[] = [];

  for (const rule of ORTHOGRAPHY_STATIC_RULES) {
    rule.pattern.lastIndex = 0;
    const m = rule.pattern.exec(current);
    if (!m) continue;
    rule.pattern.lastIndex = 0;
    const next = current.replace(rule.pattern, rule.replacement);
    if (next !== current) {
      rule.pattern.lastIndex = 0;
      issues.push(
        Object.freeze({
          code: rule.code,
          confidence: rule.confidence,
          beforeSnippet: restore(m[0]),
          afterSnippet: restore(m[0].replace(rule.pattern, rule.replacement)),
          ruleBasisKo: rule.ruleBasisKo,
        }),
      );
      current = next;
    }
  }

  const vowelAcronymRe = /(?<![A-Za-z0-9])(API|GPU|UI|CLI|MCP|SDK|AI|IP)(이|을|은)(?![가-힣A-Za-z0-9])/gu;
  for (const m of current.matchAll(vowelAcronymRe)) {
    const acronym = m[1]!;
    const badJosa = m[2]!;
    const fixedJosa = VOWEL_JOSA_MAP[badJosa] ?? badJosa;
    issues.push(
      Object.freeze({
        code: "G-JOSA-V",
        confidence: "definite",
        beforeSnippet: `${acronym}${badJosa}`,
        afterSnippet: `${acronym}${fixedJosa}`,
        ruleBasisKo: resolveJosa(`'${acronym}'의 한국어 발음 끝소리에 받침이 없으므로 조사 '${fixedJosa}'을(를) 결합합니다.`),
      }),
    );
  }
  current = current.replace(vowelAcronymRe, (_all, acr: string, josa: string) => `${acr}${VOWEL_JOSA_MAP[josa] ?? josa}`);

  const consonantAcronymRe = /(?<![A-Za-z0-9])(LLM|URL|HTML|SQL|DOM|RAM)(가|를|는)(?![가-힣A-Za-z0-9])/gu;
  for (const m of current.matchAll(consonantAcronymRe)) {
    const acronym = m[1]!;
    const badJosa = m[2]!;
    const fixedJosa = CONSONANT_JOSA_MAP[badJosa] ?? badJosa;
    issues.push(
      Object.freeze({
        code: "G-JOSA-C",
        confidence: "definite",
        beforeSnippet: `${acronym}${badJosa}`,
        afterSnippet: `${acronym}${fixedJosa}`,
        ruleBasisKo: resolveJosa(`'${acronym}'의 한국어 발음 끝소리에 받침(ㅁ/ㄹ)이 있으므로 조사 '${fixedJosa}'을(를) 결합합니다.`),
      }),
    );
  }
  current = current.replace(
    consonantAcronymRe,
    (_all, acr: string, josa: string) => `${acr}${CONSONANT_JOSA_MAP[josa] ?? josa}`,
  );

  return Object.freeze({
    documentId: doc.id,
    documentLabel: doc.label,
    issues: Object.freeze(issues),
    correctedText: restore(current),
  });
}

// ── Stage 3: 문서 간 용어 · 어조 · 날짜 일관성 통일 ───────────────────────────

interface TermClusterSpec {
  readonly conceptLabelKo: string;
  readonly variants: readonly string[];
  readonly forcedStandard?: string;
  readonly standardReasonKo: string;
}

const TERMINOLOGY_CLUSTERS: readonly TermClusterSpec[] = [
  {
    conceptLabelKo: "콘텐츠 표기 (외래어 표기법)",
    variants: ["콘텐츠", "컨텐츠"],
    forcedStandard: "콘텐츠",
    standardReasonKo: "국립국어원 외래어 표기법 표준어인 '콘텐츠'로 통일합니다.",
  },
  {
    conceptLabelKo: "메시지 표기 (외래어 표기법)",
    variants: ["메시지", "메세지"],
    forcedStandard: "메시지",
    standardReasonKo: "표준 외래어 표기인 '메시지'로 바로잡습니다.",
  },
  {
    conceptLabelKo: "독자·사용자 지칭",
    variants: ["사용자", "유저"],
    standardReasonKo: "문서 내 다수 빈도 표기로 통일해 용어 흔들림을 없앱니다.",
  },
  {
    conceptLabelKo: "웹툰 구획 단위",
    variants: ["컷", "패널"],
    standardReasonKo: "기획·연출 문서 내 구획 단위 명칭을 다수 표기로 일원화합니다.",
  },
  {
    conceptLabelKo: "대사 상자 명칭",
    variants: ["말풍선", "벌룬"],
    standardReasonKo: "식자·연출 문서 내 대사 상자 용어를 단일 표기로 맞춥니다.",
  },
];

const KOREAN_BOUNDARY_TAIL =
  "(?=(?:들)?(?:은|는|이|가|을|를|의|에|에서|에게|로|으로|와|과|도|만|부터|까지|마다|처럼|보다)?(?![가-힣A-Za-z0-9]))";

function countSafeTermOccurrences(text: string, term: string): number {
  const { masked } = maskQuotesAndPlaceholders(text);
  const re = new RegExp(`(?<![가-힣A-Za-z0-9])${term}${KOREAN_BOUNDARY_TAIL}`, "gu");
  return (masked.match(re) ?? []).length;
}

export function inspectKoreanStyleConsistency(
  documents: readonly WritingPolishDocument[],
): KoreanStyleConsistencyReport {
  const combinedAll = documents
    .filter((d) => d.kind !== "dialogue")
    .map((d) => d.text)
    .join("\n");
  const terminologyDrifts: TerminologyDriftItem[] = [];

  for (const cluster of TERMINOLOGY_CLUSTERS) {
    const counts: Record<string, number> = {};
    let activeVariants = 0;
    let total = 0;
    for (const v of cluster.variants) {
      const c = countSafeTermOccurrences(combinedAll, v);
      counts[v] = c;
      total += c;
      if (c > 0) activeVariants += 1;
    }
    const hasNonStandardOnly =
      Boolean(cluster.forcedStandard) &&
      total > 0 &&
      (counts[cluster.forcedStandard!] ?? 0) < total;

    if (activeVariants >= 2 || hasNonStandardOnly) {
      const recommended =
        cluster.forcedStandard ??
        [...cluster.variants].sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0))[0]!;
      terminologyDrifts.push(
        Object.freeze({
          conceptLabelKo: cluster.conceptLabelKo,
          recommendedTerm: recommended,
          rationaleKo: cluster.standardReasonKo,
          countsByVariant: Object.freeze(counts),
          totalOccurrences: total,
        }),
      );
    }
  }

  const registerMixWarnings: DocumentRegisterMixWarning[] = [];
  for (const doc of documents) {
    if (doc.kind === "dialogue") continue;
    const { masked } = maskQuotesAndPlaceholders(doc.text);
    const detected: string[] = [];
    if (/(?:합니다|습니다|됩니다|입니다|[가-힣]니다)[.?!]?(?:\s|$)/u.test(masked)) {
      detected.push("합쇼체(~합니다)");
    }
    if (/(?:해요|돼요|이에요|예요|[가-힣](?:아요|어요|여요|네요|군요|지요))[.?!]?(?:\s|$)/u.test(masked)) {
      detected.push("해요체(~해요)");
    }
    if (/(?:한다|된다|이다|있다|없다|않다|[가-힣](?:았다|었다|였다|는다))\.(?:\s|$)/u.test(masked)) {
      detected.push("해라체(~한다)");
    }
    if (detected.length >= 2) {
      registerMixWarnings.push(
        Object.freeze({
          documentId: doc.id,
          documentLabel: doc.label,
          detectedRegistersKo: Object.freeze(detected),
        }),
      );
    }
  }

  const dateFormats: string[] = [];
  if (/\d{4}-\d{2}-\d{2}/u.test(combinedAll)) dateFormats.push("YYYY-MM-DD");
  if (/\d{4}\.\s*\d{1,2}\.\s*\d{1,2}/u.test(combinedAll)) dateFormats.push("YYYY.MM.DD");
  if (/\d{4}년\s*\d{1,2}월\s*\d{1,2}일/u.test(combinedAll)) dateFormats.push("YYYY년 M월 D일");

  const hasDateDrift = dateFormats.length >= 2;
  return Object.freeze({
    terminologyDrifts: Object.freeze(terminologyDrifts),
    registerMixWarnings: Object.freeze(registerMixWarnings),
    dateFormatsDetected: Object.freeze(dateFormats),
    hasDateDrift,
    isClean: terminologyDrifts.length === 0 && registerMixWarnings.length === 0 && !hasDateDrift,
  });
}

function hangulFinalJongseong(word: string): number {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return 0;
  return (last - 0xac00) % 28;
}

function harmonizeAttachedJosa(recommended: string, josa: string): string {
  if (!josa) return "";
  const jong = hangulFinalJongseong(recommended);
  const hasBatchim = jong !== 0;
  if (josa === "은" || josa === "는") return hasBatchim ? "은" : "는";
  if (josa === "이" || josa === "가") return hasBatchim ? "이" : "가";
  if (josa === "을" || josa === "를") return hasBatchim ? "을" : "를";
  if (josa === "과" || josa === "와") return hasBatchim ? "과" : "와";
  if (josa === "으로" || josa === "로") return !hasBatchim || jong === 8 ? "로" : "으로";
  return josa;
}

export function applyTerminologyUnificationToText(
  text: string,
  drift: TerminologyDriftItem,
): string {
  const { masked, restore } = maskQuotesAndPlaceholders(text);
  let current = masked;
  for (const variant of Object.keys(drift.countsByVariant)) {
    if (variant === drift.recommendedTerm) continue;
    const re = new RegExp(
      `(?<![가-힣A-Za-z0-9])${variant}(들)?(은|는|이|가|을|를|의|에|에서|에게|으로|로|와|과|도|만|부터|까지|마다|처럼|보다)?(?![가-힣A-Za-z0-9])`,
      "gu",
    );
    current = current.replace(re, (_all, plural?: string, josa?: string) => {
      const base = `${drift.recommendedTerm}${plural ?? ""}`;
      return `${base}${harmonizeAttachedJosa(base, josa ?? "")}`;
    });
  }
  return restore(current);
}

/**
 * 3단계 표준 파이프라인 실행:
 * 1) humanize-korean / translation-polisher -> 2) korean-grammar-checker -> 3) korean-style-guide
 */
export function runKoreanThreeStagePipeline(
  documents: readonly WritingPolishDocument[],
): readonly { readonly documentId: string; readonly nextText: string; readonly changed: boolean }[] {
  const stage1Docs = documents.map((doc) => {
    const r1 = auditKoreanAiAndTranslationese(doc);
    const afterStage1 =
      !r1.skippedDialogueGenre && r1.lockTokensVerified && !r1.overEditBlocked ? r1.humanizedText : doc.text;
    const r2 = inspectKoreanOrthography({ ...doc, text: afterStage1 });
    const afterStage2 = verifyLockTokensPreserved(doc.text, r2.correctedText).preserved
      ? r2.correctedText
      : afterStage1;
    return { ...doc, text: afterStage2 };
  });

  const consistency = inspectKoreanStyleConsistency(stage1Docs);
  return Object.freeze(
    stage1Docs.map((staged, idx) => {
      let finalText = staged.text;
      if (staged.kind !== "dialogue") {
        for (const drift of consistency.terminologyDrifts) {
          const candidate = applyTerminologyUnificationToText(finalText, drift);
          if (verifyLockTokensPreserved(documents[idx]!.text, candidate).preserved) {
            finalText = candidate;
          }
        }
      }
      return Object.freeze({
        documentId: staged.id,
        nextText: finalText,
        changed: finalText !== documents[idx]!.text,
      });
    }),
  );
}
