/**
 * 자동 검사 고리(M5): 사전 검사 결과를 문제 컷 목록과 다음 행동으로 묶는다.
 * 검사는 규칙 기반 결과만 받는다. 실행하지 않은 검사는 실행한 것처럼 표시하지
 * 않고 notRun에 남긴다. 재생성은 후보 표시까지만 하고 실행하지 않는다.
 */

export type AutoCheckCategory = "consistency" | "lettering" | "spec" | "rights" | "disclosure" | "review" | "other";
export type AutoCheckAction = "regenerate-candidate" | "fix-lettering" | "fix-spec" | "confirm-rights" | "fill-disclosure" | "send-review" | "check-manually";

export interface AutoCheckIssueInput {
  readonly code: string;
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly path?: string;
}

export interface AutoCheckProblemCut {
  readonly key: string;
  readonly label: string;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly categories: readonly AutoCheckCategory[];
  readonly actions: readonly AutoCheckAction[];
  readonly messages: readonly string[];
}

export interface AutoCheckLoopResult {
  readonly problemCuts: readonly AutoCheckProblemCut[];
  readonly regenerationCandidates: readonly string[];
  readonly checksRun: readonly AutoCheckCategory[];
  readonly checksNotRun: readonly AutoCheckCategory[];
}

export const AUTO_CHECK_CATEGORY_LABELS: Record<AutoCheckCategory, string> = {
  consistency: "일관성", lettering: "식자", spec: "규격", rights: "소재 권리",
  disclosure: "AI 고지", review: "검토 상태", other: "기타",
};

export const AUTO_CHECK_ACTION_LABELS: Record<AutoCheckAction, string> = {
  "regenerate-candidate": "재생성 후보",
  "fix-lettering": "식자 고치기",
  "fix-spec": "규격 맞추기",
  "confirm-rights": "권리 확인",
  "fill-disclosure": "고지 채우기",
  "send-review": "검토로 보내기",
  "check-manually": "직접 확인",
};

function categorize(code: string): AutoCheckCategory {
  const upper = code.toUpperCase();
  if (/BUBBLE|LETTER|LEGIB|DIALOGUE|TEXT_/u.test(upper)) return "lettering";
  if (/IMAGE|WIDTH|HEIGHT|DIMENSION|BYTE|SLICE|THUMB/u.test(upper)) return "spec";
  if (/RIGHT|LICENSE|ASSET/u.test(upper)) return "rights";
  if (/AI_|DISCLOSURE|PROVENANCE/u.test(upper)) return "disclosure";
  if (/APPROV|REVIEW|COMMENT|LOCK/u.test(upper)) return "review";
  if (/CONSIST|IDENTITY|CHARACTER|FACE|OUTFIT/u.test(upper)) return "consistency";
  return "other";
}

function actionFor(category: AutoCheckCategory, code: string): AutoCheckAction {
  switch (category) {
    case "consistency": return "regenerate-candidate";
    case "lettering": return "fix-lettering";
    case "spec": return /WITHOUT_IMAGE|MISSING/u.test(code.toUpperCase()) ? "regenerate-candidate" : "fix-spec";
    case "rights": return "confirm-rights";
    case "disclosure": return "fill-disclosure";
    case "review": return "send-review";
    default: return "check-manually";
  }
}

function cutKeyOf(path: string | undefined): { key: string; label: string } {
  const page = path?.match(/pages\[(\d+)\]/u);
  if (page) return { key: `page-${page[1]}`, label: `${Number(page[1]) + 1}번째 페이지` };
  if (path && path.trim() && path.trim().length <= 40) return { key: path, label: path };
  return { key: "work", label: "작품 전체" };
}

export function buildAutoCheckLoop(input: {
  readonly issues: readonly AutoCheckIssueInput[];
  /** 실제로 실행한 검사만 true로 넘긴다. */
  readonly checksRun: Partial<Record<AutoCheckCategory, boolean>>;
}): AutoCheckLoopResult {
  const grouped = new Map<string, {
    label: string; errorCount: number; warningCount: number;
    categories: Set<AutoCheckCategory>; actions: Set<AutoCheckAction>; messages: string[];
  }>();
  for (const issue of input.issues) {
    const { key, label } = cutKeyOf(issue.path);
    const entry = grouped.get(key) ?? {
      label, errorCount: 0, warningCount: 0,
      categories: new Set<AutoCheckCategory>(), actions: new Set<AutoCheckAction>(), messages: [],
    };
    if (issue.severity === "error") entry.errorCount += 1; else entry.warningCount += 1;
    const category = categorize(issue.code);
    entry.categories.add(category);
    entry.actions.add(actionFor(category, issue.code));
    if (entry.messages.length < 3) entry.messages.push(issue.message);
    grouped.set(key, entry);
  }
  const problemCuts = [...grouped.entries()]
    .map(([key, entry]) => ({
      key, label: entry.label,
      errorCount: entry.errorCount, warningCount: entry.warningCount,
      categories: [...entry.categories], actions: [...entry.actions], messages: entry.messages,
    }))
    .sort((a, b) => b.errorCount - a.errorCount || b.warningCount - a.warningCount || a.key.localeCompare(b.key));
  const allCategories: AutoCheckCategory[] = ["consistency", "lettering", "spec", "rights", "disclosure", "review"];
  return {
    problemCuts,
    regenerationCandidates: problemCuts.filter((cut) => cut.actions.includes("regenerate-candidate")).map((cut) => cut.key),
    checksRun: allCategories.filter((category) => input.checksRun[category] === true),
    checksNotRun: allCategories.filter((category) => input.checksRun[category] !== true),
  };
}
