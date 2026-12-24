/**
 * fresh-ideas-continuity-term-guard.ts
 *
 * 채널 초안·콘티 대사에서 기계적 조사 병기(`이(가)`, `을(를)`, `은(는)`, `과(와)`, `로(으로)`),
 * 사용자 지정 고유명사 표기 흔들림(예: 컨텐츠->콘텐츠, 메세지->메시지), 과잉 연속 느낌표를 탐지하고
 * 앞말의 소리에 맞춘 정규화 교정본을 반환한다. 읽는 소리를 모르는 이름 뒤의 병기는 교정본에도 남으므로
 * 직접 고칠 곳으로 따로 센다.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

import { findJosaMarks } from "@/shared/lib/josa-mark-diagnostics";
import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface TermNormalizationRule {
  readonly wrongVariant: string;
  readonly canonicalTerm: string;
}

export interface ContinuityTermIssue {
  readonly kind: "mechanical-particle" | "term-drift" | "exclamation-excess";
  readonly matchedText: string;
  /** 고칠 말. 읽는 소리를 몰라 작가가 직접 골라야 하면 null. */
  readonly suggestedReplacement: string | null;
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

const MULTI_EXCLAMATION_TEST_RE = /!{2,}/u;
const MULTI_EXCLAMATION_REPLACE_RE = /!{2,}/gu;
const EMPTY_ISSUES: readonly ContinuityTermIssue[] = Object.freeze([]);

function summaryBadge(issues: readonly ContinuityTermIssue[]): string {
  const manual = issues.filter((issue) => issue.suggestedReplacement === null).length;
  const counts = [
    issues.length > manual ? `교정 가능 ${issues.length - manual}건` : null,
    manual > 0 ? `직접 고칠 곳 ${manual}건` : null,
  ];
  return `용어·조사 ${counts.filter((count) => count !== null).join(" · ")}`;
}

export function auditAndNormalizeContinuityTerms(
  rawText: string,
  customRules: readonly TermNormalizationRule[] = DEFAULT_STUDIO_TERM_RULES,
): ContinuityTermGuardReport {
  const issues: ContinuityTermIssue[] = [];
  let working = rawText;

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

  // 이름을 바꾼 다음에 고른다. «왕->공주» 규칙이 있으면 «왕이(가)»가 «공주가»가 되어야 한다.
  for (const { word, mark, choice } of findJosaMarks(working)) {
    issues.push({
      kind: "mechanical-particle",
      matchedText: `${word}${mark}`,
      suggestedReplacement: choice === null ? null : `${word}${choice}`,
      reasonKo: choice === null
        ? "읽는 소리를 알 수 없는 말 뒤의 조사 병기라 하나만 남기고 직접 정리"
        : "기계적 괄호 조사 병기를 앞 음절 받침 유무에 맞춰 자연스러운 단일 조사로 교정",
    });
  }
  working = resolveJosa(working);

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
    summaryBadgeKo: summaryBadge(issues),
  });
}
