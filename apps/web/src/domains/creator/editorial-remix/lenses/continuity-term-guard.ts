/**
 * fresh-ideas-continuity-term-guard.ts
 *
 * 채널 초안·콘티 대사에서 기계적 조사 병기(`이(가)`, `을(를)`, `은(는)`, `과(와)`, `로(으로)`),
 * 사용자 지정 고유명사 표기 흔들림(예: 컨텐츠->콘텐츠, 메세지->메시지), 과잉 연속 느낌표를 탐지하고
 * 앞 음절 받침·ㄹ 받침 규칙을 준수하는 정규화 교정본을 반환한다.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

export interface TermNormalizationRule {
  readonly wrongVariant: string;
  readonly canonicalTerm: string;
}

export interface ContinuityTermIssue {
  readonly kind: "mechanical-particle" | "term-drift" | "exclamation-excess";
  readonly matchedText: string;
  readonly suggestedReplacement: string;
  readonly reasonKo: string;
}

export interface ContinuityTermGuardReport {
  readonly cleanPassed: boolean;
  readonly issueCount: number;
  readonly issues: readonly ContinuityTermIssue[];
  readonly normalizedText: string;
  readonly summaryBadgeKo: string;
}

export const DEFAULT_STUDIO_TERM_RULES: readonly TermNormalizationRule[] = Object.freeze([
  Object.freeze({ wrongVariant: "컨텐츠", canonicalTerm: "콘텐츠" }),
  Object.freeze({ wrongVariant: "메세지", canonicalTerm: "메시지" }),
  Object.freeze({ wrongVariant: "캐릭 ", canonicalTerm: "캐릭터 " }),
  Object.freeze({ wrongVariant: "판넬", canonicalTerm: "패널" }),
]);

const MECHANICAL_PARTICLE_MATCH_RE =
  /([가-힣])(이\(가\)|을\(를\)|은\(는\)|과\(와\)|로\(으로\)|\(으\)로)/gu;
const MULTI_EXCLAMATION_TEST_RE = /!{2,}/u;
const MULTI_EXCLAMATION_REPLACE_RE = /!{2,}/gu;
const EMPTY_ISSUES: readonly ContinuityTermIssue[] = Object.freeze([]);

function hasBatchim(char: string): boolean {
  const code = char.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

function hasRieulBatchim(char: string): boolean {
  const code = char.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 === 8;
}

function resolveKoreanParticle(prevChar: string, pattern: string): string {
  const batchim = hasBatchim(prevChar);
  switch (pattern) {
    case "이(가)":
      return batchim ? "이" : "가";
    case "을(를)":
      return batchim ? "을" : "를";
    case "은(는)":
      return batchim ? "은" : "는";
    case "과(와)":
      return batchim ? "과" : "와";
    case "로(으로)":
    case "(으)로":
      return !batchim || hasRieulBatchim(prevChar) ? "로" : "으로";
    default:
      return pattern;
  }
}

export function auditAndNormalizeContinuityTerms(
  rawText: string,
  customRules: readonly TermNormalizationRule[] = DEFAULT_STUDIO_TERM_RULES,
): ContinuityTermGuardReport {
  const issues: ContinuityTermIssue[] = [];
  let working = rawText;

  if (working.includes("(")) {
    MECHANICAL_PARTICLE_MATCH_RE.lastIndex = 0;
    working = working.replace(
      MECHANICAL_PARTICLE_MATCH_RE,
      (_full, prevChar: string, particlePattern: string) => {
        const resolved = resolveKoreanParticle(prevChar, particlePattern);
        issues.push({
          kind: "mechanical-particle",
          matchedText: `${prevChar}${particlePattern}`,
          suggestedReplacement: `${prevChar}${resolved}`,
          reasonKo: "기계적 괄호 조사 병기를 앞 음절 받침 유무에 맞춰 자연스러운 단일 조사로 교정",
        });
        return `${prevChar}${resolved}`;
      },
    );
  }

  for (let i = 0; i < customRules.length; i += 1) {
    const rule = customRules[i]!;
    if (!rule.wrongVariant || rule.wrongVariant === rule.canonicalTerm) continue;
    if (working.includes(rule.wrongVariant)) {
      issues.push({
        kind: "term-drift",
        matchedText: rule.wrongVariant,
        suggestedReplacement: rule.canonicalTerm,
        reasonKo: `표준 용어 통일 (${rule.wrongVariant} → ${rule.canonicalTerm})`,
      });
      working = working.split(rule.wrongVariant).join(rule.canonicalTerm);
    }
  }

  if (working.includes("!!") && MULTI_EXCLAMATION_TEST_RE.test(working)) {
    issues.push({
      kind: "exclamation-excess",
      matchedText: "!!",
      suggestedReplacement: ".",
      reasonKo: "과잉 연속 느낌표를 차분한 종결 부호로 정돈",
    });
    working = working.replace(MULTI_EXCLAMATION_REPLACE_RE, ".");
  }

  if (issues.length === 0) {
    return Object.freeze({
      cleanPassed: true,
      issueCount: 0,
      issues: EMPTY_ISSUES,
      normalizedText: working,
      summaryBadgeKo: "용어·조사 일관성 통과 (0건)",
    });
  }

  return Object.freeze({
    cleanPassed: false,
    issueCount: issues.length,
    issues: Object.freeze(issues),
    normalizedText: working,
    summaryBadgeKo: `용어·조사 교정 가능 ${issues.length}건`,
  });
}
