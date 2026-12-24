/**
 * 컷 설명·태그가 정체성 앵커의 고정 토큰과 부딪히는지 보는 규칙 점검.
 *
 * 생성 결과를 눈으로 보기 전에, 설명 문장 자체가 고정 특징을 바꾸라고
 * 말하고 있지 않은지 잡는 단계다. 규칙은 일부러 단순하게 둔다.
 * 색 이름 사전, 좌우 뒤집힘, 식별 요소 삭제 표현, 팔레트 밖 색상 코드,
 * 금지 항목 언급만 본다. 못 잡는 충돌이 있다는 뜻이기도 해서, 결과는
 * "통과하면 같아진다"가 아니라 "설명에서 찾을 수 있는 충돌 목록"이다.
 */

import type {
  CharacterIdentityAnchor,
  FixedTraitCategory,
} from "./character-identity-anchor";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type IdentityCheckSeverity = "conflict" | "warn";

export interface IdentityCheckIssue {
  readonly id: string;
  readonly severity: IdentityCheckSeverity;
  readonly category: FixedTraitCategory | "prohibition";
  readonly message: string;
  /** 설명에서 찾은 근거 조각. */
  readonly evidence: string;
}

export interface IdentityCheckResult {
  readonly issues: readonly IdentityCheckIssue[];
  readonly conflictCount: number;
  readonly warnCount: number;
  /** 100에서 충돌 25점, 주의 8점씩 뺀 값. 0 아래로 내려가지 않는다. */
  readonly score: number;
  readonly ok: boolean;
}

export interface CutDescriptionInput {
  readonly description?: string;
  readonly tags?: readonly string[];
}

/**
 * 색 이름 사전. 같은 묶음 안의 말은 같은 색으로 본다.
 * 예: 앵커 머리 색이 "흑청"이면 설명의 "검은 머리"는 충돌이 아니다.
 */
const COLOR_GROUPS: readonly (readonly string[])[] = [
  ["검정", "검은", "흑발", "흑청", "블랙", "black"],
  ["갈색", "브라운", "체스트넛", "밤색", "brown"],
  ["금발", "노란", "옐로", "블론드", "blonde", "yellow"],
  ["빨간", "빨강", "적발", "레드", "red"],
  ["파란", "파랑", "청발", "블루", "blue"],
  ["초록", "녹색", "그린", "green"],
  ["보라", "퍼플", "purple", "violet"],
  ["분홍", "핑크", "pink"],
  ["흰", "백발", "화이트", "실버", "은발", "white", "silver"],
  ["회색", "그레이", "gray", "grey"],
  ["주황", "오렌지", "orange"],
  ["앰버", "호박색", "amber", "골드", "금색", "gold"],
];

function colorGroupsIn(text: string): ReadonlySet<number> {
  const lower = text.toLowerCase();
  const found = new Set<number>();
  COLOR_GROUPS.forEach((group, index) => {
    if (group.some((word) => lower.includes(word))) found.add(index);
  });
  return found;
}

function firstColorWord(text: string, groupIndex: number): string {
  const lower = text.toLowerCase();
  return COLOR_GROUPS[groupIndex].find((word) => lower.includes(word)) ?? "";
}

const HAIR_WORDS = ["머리", "헤어", "hair"];
const EYE_WORDS = ["눈동자", "눈 색", "눈색", "홍채", "eyes", "iris"];
const FACE_WORDS = ["얼굴", "클로즈업", "face", "close-up", "close up"];
const MARK_KEYWORDS = ["흉터", "점", "문신", "주근깨", "이어링", "귀걸이", "안경", "링", "핀"];
const REMOVAL_WORDS = ["없음", "없애", "제거", "지우", "빼고", "생략", "remove", "without"];

function includesAny(text: string, words: readonly string[]): string {
  const lower = text.toLowerCase();
  return words.find((word) => lower.includes(word)) ?? "";
}

/** 색 말과 부위 말 사이 간격이 3자 이내면 붙어 있는 것으로 본다. */
function isAdjacentToPart(text: string, colorWord: string, partWords: readonly string[]): boolean {
  const lower = text.toLowerCase();
  const colorAt = lower.indexOf(colorWord);
  if (colorAt < 0) return false;
  const colorEnd = colorAt + colorWord.length;
  for (const part of partWords) {
    let from = 0;
    for (;;) {
      const partAt = lower.indexOf(part, from);
      if (partAt < 0) break;
      const partEnd = partAt + part.length;
      const gap = partAt >= colorEnd ? partAt - colorEnd : colorAt - partEnd;
      if (gap >= 0 && gap <= 3) return true;
      from = partAt + 1;
    }
  }
  return false;
}

/** 앵커 쪽 색과 설명 쪽 색이 서로 다른 묶음이면 충돌로 본다. */
function checkColor(
  anchorColorText: string,
  cutText: string,
  partWords: readonly string[],
  category: FixedTraitCategory,
  partLabel: string,
  issues: IdentityCheckIssue[],
): void {
  if (!anchorColorText || !includesAny(cutText, partWords)) return;
  const anchorGroups = colorGroupsIn(anchorColorText);
  if (anchorGroups.size === 0) return;
  for (const group of colorGroupsIn(cutText)) {
    if (anchorGroups.has(group)) continue;
    // 다른 부위 색일 수 있어, 색 말이 부위 말과 붙어 있을 때만 잡는다.
    // "금발 머리"·"머리 색 빨강"은 잡고 "머리는 묶었고 빨간 리본"은 안 잡는다.
    const word = firstColorWord(cutText, group);
    if (!isAdjacentToPart(cutText, word, partWords)) continue;
    issues.push({
      id: `${category}-color-conflict`,
      severity: "conflict",
      category,
      message: resolveJosa(`${partLabel}이(가) 앵커(${anchorColorText})와 다르게 적혀 있어요.`),
      evidence: word,
    });
    return;
  }
}

function checkMarks(
  anchor: CharacterIdentityAnchor,
  cutText: string,
  issues: IdentityCheckIssue[],
): void {
  for (const mark of anchor.fixed.marks) {
    const keyword = includesAny(mark, MARK_KEYWORDS);
    if (!keyword) continue;
    const anchorSide = mark.includes("왼쪽") || mark.includes("좌측")
      ? "왼쪽"
      : mark.includes("오른쪽") || mark.includes("우측")
        ? "오른쪽"
        : "";
    if (anchorSide && cutText.includes(keyword)) {
      const opposite = anchorSide === "왼쪽" ? ["오른쪽", "우측"] : ["왼쪽", "좌측"];
      const found = includesAny(cutText, opposite);
      // 반대쪽 말이 식별 요소 근처에 있을 때만 뒤집힘으로 본다.
      if (found) {
        const at = cutText.indexOf(found);
        const nearby = cutText.slice(Math.max(0, at - 14), at + found.length + 14);
        if (nearby.includes(keyword)) {
          issues.push({
            id: `mark-side-flip:${mark}`,
            severity: "conflict",
            category: "mark",
            message: `식별 요소의 좌우가 바뀌어 적혀 있어요. 앵커: ${mark}`,
            evidence: nearby.trim(),
          });
          continue;
        }
      }
    }
    if (cutText.includes(keyword)) {
      const at = cutText.indexOf(keyword);
      const nearby = cutText.slice(Math.max(0, at - 10), at + keyword.length + 10);
      const removal = includesAny(nearby, REMOVAL_WORDS);
      if (removal) {
        issues.push({
          id: `mark-removed:${mark}`,
          severity: "conflict",
          category: "mark",
          message: `식별 요소를 빼라고 적혀 있어요. 앵커: ${mark}`,
          evidence: nearby.trim(),
        });
      }
    } else if (includesAny(cutText, FACE_WORDS)) {
      issues.push({
        id: `mark-missing:${mark}`,
        severity: "warn",
        category: "mark",
        message: `얼굴이 보이는 컷인데 식별 요소가 설명에 없어요. 앵커: ${mark}`,
        evidence: includesAny(cutText, FACE_WORDS),
      });
    }
  }
}

function checkPalette(
  anchor: CharacterIdentityAnchor,
  cutText: string,
  issues: IdentityCheckIssue[],
): void {
  if (anchor.fixed.palette.length === 0) return;
  const known = new Set(anchor.fixed.palette.map((color) => color.code.toUpperCase()));
  const codes = cutText.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
  for (const code of codes) {
    if (known.has(code.toUpperCase())) continue;
    issues.push({
      id: `palette-unknown:${code.toUpperCase()}`,
      severity: "warn",
      category: "palette",
      message: `팔레트에 없는 색상 코드가 적혀 있어요: ${code.toUpperCase()}`,
      evidence: code,
    });
  }
}

function checkProhibitions(
  anchor: CharacterIdentityAnchor,
  cutText: string,
  issues: IdentityCheckIssue[],
): void {
  for (const prohibition of anchor.fixed.prohibitions) {
    // 금지 문장 전체가 설명에 그대로 들어갈 일은 드물다. 핵심 명사만 본다.
    const core = prohibition
      .replace(/(금지|하지 않기|하지 말 것|않기|말 것)\.?$/g, "")
      .trim();
    if (core.length < 3 || !cutText.includes(core)) continue;
    issues.push({
      id: `prohibition:${core}`,
      severity: "conflict",
      category: "prohibition",
      message: `금지 항목이 설명에 들어 있어요: ${prohibition}`,
      evidence: core,
    });
  }
}

/**
 * 컷 설명과 태그를 앵커와 대조한다.
 * 설명이 비어 있으면 점검할 것이 없어 빈 결과를 돌려준다.
 */
export function checkCutConsistency(
  anchor: CharacterIdentityAnchor,
  cut: CutDescriptionInput,
): IdentityCheckResult {
  const cutText = [cut.description ?? "", ...(cut.tags ?? [])].join(" ").trim();
  const issues: IdentityCheckIssue[] = [];
  if (cutText) {
    checkColor(anchor.fixed.hairColor, cutText, HAIR_WORDS, "hair", "머리 색", issues);
    checkColor(anchor.fixed.eyes, cutText, EYE_WORDS, "eyes", "눈 색", issues);
    checkMarks(anchor, cutText, issues);
    checkPalette(anchor, cutText, issues);
    checkProhibitions(anchor, cutText, issues);
  }
  const conflictCount = issues.filter((issue) => issue.severity === "conflict").length;
  const warnCount = issues.length - conflictCount;
  return {
    issues: Object.freeze(issues),
    conflictCount,
    warnCount,
    score: Math.max(0, 100 - conflictCount * 25 - warnCount * 8),
    ok: conflictCount === 0,
  };
}
