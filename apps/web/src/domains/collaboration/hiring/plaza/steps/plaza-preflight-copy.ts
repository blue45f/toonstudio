/**
 * 원고 점검 결과를 화면 문구로. 서버의 issue.code(서버 코드 전수: width_mismatch · dpi_mismatch ·
 * color_profile_mismatch · no_changed_layers · unresolved_mandatory_pins)를 ko·en 문장으로 바꾼다.
 * 서버 한글 문장(messageKo·summaryKo)은 쓰지 않는다. 서버 점검이 안 되면 같은 규칙을 이 기기에서 대조한다.
 */

import type { ManuscriptColorProfileView } from "@/platform/studio-ecosystem-client";

import type { KitDraft } from "./plaza-starter-kit";

export type PreflightIssueCode =
  | "width_mismatch"
  | "dpi_mismatch"
  | "color_profile_mismatch"
  | "no_changed_layers"
  | "unresolved_mandatory_pins";

export interface PreflightIssue {
  readonly code: string;
  readonly severity: "blocker" | "warning";
}

/** 화면이 그리는 결과(서버·이 기기 공통). */
export interface PreflightOutcome {
  readonly passed: boolean;
  readonly issues: readonly PreflightIssue[];
  readonly expected: { readonly widthPx: number; readonly dpi: number; readonly colorProfile: ManuscriptColorProfileView };
  readonly detected: { readonly widthPx: number | null; readonly dpi: number | null; readonly colorProfile: ManuscriptColorProfileView | null };
  readonly unresolvedPins: number;
}

export interface PreflightInput {
  readonly widthPx: number;
  readonly dpi: number;
  readonly colorProfile: ManuscriptColorProfileView;
  readonly changedLayers: number;
  readonly unresolvedPins: number;
}

type Pair = { readonly ko: string; readonly en: string };

const ISSUE_COPY: Readonly<Record<PreflightIssueCode, Pair>> = {
  width_mismatch: { ko: "가로 폭이 달라요: 기준 {expected}px, 파일 {detected}px", en: "Width differs: expected {expected} px, file is {detected} px" },
  dpi_mismatch: { ko: "해상도가 달라요: 기준 {expected}dpi, 파일 {detected}dpi", en: "Resolution differs: expected {expected} dpi, file is {detected} dpi" },
  color_profile_mismatch: { ko: "색 모드가 달라요: 기준 {expected}, 파일 {detected}", en: "Color mode differs: expected {expected}, file is {detected}" },
  no_changed_layers: { ko: "고친 레이어 이름이 없어요", en: "No changed layers were listed" },
  unresolved_mandatory_pins: { ko: "꼭 고칠 수정 핀 {detected}개가 남았어요", en: "{detected} required fix pins are still open" },
};

const UNKNOWN_ISSUE: Pair = { ko: "확인이 필요한 항목이 있어요", en: "Something needs checking" };

function fill(text: string, vars: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** 이슈 한 줄. 모르는 코드는 일반 문장(서버 한글을 그대로 쓰지 않는다). */
export function preflightIssueText(issue: PreflightIssue, outcome: PreflightOutcome, isKo: boolean): string {
  const pair = (ISSUE_COPY as Readonly<Record<string, Pair | undefined>>)[issue.code] ?? UNKNOWN_ISSUE;
  const template = isKo ? pair.ko : pair.en;
  switch (issue.code) {
    case "width_mismatch":
      return fill(template, { expected: outcome.expected.widthPx, detected: outcome.detected.widthPx ?? "?" });
    case "dpi_mismatch":
      return fill(template, { expected: outcome.expected.dpi, detected: outcome.detected.dpi ?? "?" });
    case "color_profile_mismatch":
      return fill(template, { expected: outcome.expected.colorProfile, detected: outcome.detected.colorProfile ?? "?" });
    case "unresolved_mandatory_pins":
      return fill(template, { detected: outcome.unresolvedPins });
    default:
      return template;
  }
}

/** 서버와 같은 규칙으로 이 기기에서 대조한다. */
export function runLocalPreflight(kit: KitDraft, input: PreflightInput): PreflightOutcome {
  const issues: PreflightIssue[] = [];
  if (input.widthPx !== kit.canvasWidthPx) issues.push({ code: "width_mismatch", severity: "blocker" });
  if (input.dpi !== kit.dpi) issues.push({ code: "dpi_mismatch", severity: "warning" });
  if (input.colorProfile !== kit.colorProfile) issues.push({ code: "color_profile_mismatch", severity: "blocker" });
  if (input.changedLayers <= 0) issues.push({ code: "no_changed_layers", severity: "warning" });
  if (input.unresolvedPins > 0) issues.push({ code: "unresolved_mandatory_pins", severity: "blocker" });
  return {
    passed: !issues.some((issue) => issue.severity === "blocker"),
    issues,
    expected: { widthPx: kit.canvasWidthPx, dpi: kit.dpi, colorProfile: kit.colorProfile },
    detected: { widthPx: input.widthPx, dpi: input.dpi, colorProfile: input.colorProfile },
    unresolvedPins: Math.max(0, Math.trunc(input.unresolvedPins)),
  };
}
