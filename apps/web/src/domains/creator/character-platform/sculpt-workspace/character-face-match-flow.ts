/**
 * 얼굴 파츠 추천(G05) — 화면 흐름의 순수 부분: 미리 고르기 · 적용 목록 · 수동 점 옮기기 · 상태 문구.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  FACE_MATCH_CATEGORY_LABELS,
  FACE_MATCH_MANUAL_POINT_LABELS,
  type FaceMatchCategory,
  type FaceMatchManualPointId,
  type FaceMatchManualPoints,
} from "./character-face-match-descriptors";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";

import type { FaceMatchReport } from "./character-face-match-analysis";
import type { CharacterSlotEntry } from "./character-sculpt-contract";

/** 범주별 고른 항목 id. null 이면 그 범주는 지금 그대로 둔다. */
export type FaceMatchSelections = Readonly<Record<FaceMatchCategory, string | null>>;

export function initialFaceMatchSelections(report: FaceMatchReport): FaceMatchSelections {
  const selections = { "face-shape": null, eyes: null, nose: null, mouth: null } as Record<FaceMatchCategory, string | null>;
  for (const category of report.categories) selections[category.category] = category.preselectedId;
  return Object.freeze(selections);
}

/** 고른 항목을 카탈로그 순서(얼굴형 → 눈 → 코 → 입)대로. 후보 밖 id 는 버린다. */
export function faceMatchEntriesToApply(report: FaceMatchReport, selections: FaceMatchSelections): readonly CharacterSlotEntry[] {
  const entries: CharacterSlotEntry[] = [];
  for (const category of report.categories) {
    const id = selections[category.category];
    if (!id || !category.candidates.some((candidate) => candidate.entryId === id)) continue;
    const entry = findCharacterSlotEntry(id);
    if (entry && entry.slot === category.category) entries.push(entry);
  }
  return Object.freeze(entries);
}

export function faceMatchApplyLabel(entries: readonly CharacterSlotEntry[]): string {
  const parts = entries.map((entry) => `${FACE_MATCH_CATEGORY_LABELS[entry.slot as FaceMatchCategory]} ${entry.label}`);
  return `얼굴 파츠 추천: ${parts.join(" · ")}`;
}

/** 키보드로 점을 옮긴다(이미지 안으로 제한). step 은 이미지 긴 변 대비 비율. */
export function moveFaceMatchManualPoint(
  points: FaceMatchManualPoints,
  id: FaceMatchManualPointId,
  dx: number,
  dy: number,
  width: number,
  height: number,
): FaceMatchManualPoints {
  const point = points[id];
  const next = {
    x: Math.max(0, Math.min(width, point.x + dx)),
    y: Math.max(0, Math.min(height, point.y + dy)),
  };
  return Object.freeze({ ...points, [id]: next });
}

export function placeFaceMatchManualPoint(
  points: FaceMatchManualPoints,
  id: FaceMatchManualPointId,
  x: number,
  y: number,
  width: number,
  height: number,
): FaceMatchManualPoints {
  return Object.freeze({ ...points, [id]: { x: Math.max(0, Math.min(width, x)), y: Math.max(0, Math.min(height, y)) } });
}

export function describeFaceMatchManualPoint(id: FaceMatchManualPointId, points: FaceMatchManualPoints, width: number, height: number): string {
  const point = points[id];
  return `${FACE_MATCH_MANUAL_POINT_LABELS[id]} — 가로 ${Math.round((point.x / Math.max(1, width)) * 100)}%, 세로 ${Math.round((point.y / Math.max(1, height)) * 100)}%`;
}

/** 수동 점이 얼굴 모양으로 말이 되는지(눈이 겹치지 않고 턱이 눈보다 아래). 아니면 고칠 이유를 돌려준다. */
export function faceMatchManualPointsProblem(points: FaceMatchManualPoints): string | null {
  const iod = Math.hypot(points.eyeB.x - points.eyeA.x, points.eyeB.y - points.eyeA.y);
  if (iod < 4) return "두 눈 점이 너무 가까워요. 각 눈의 가운데에 놓아 주세요.";
  const eyeY = (points.eyeA.y + points.eyeB.y) / 2;
  if (points.chin.y <= eyeY) return "턱끝 점이 눈보다 아래에 있어야 해요.";
  if (Math.hypot(points.mouthB.x - points.mouthA.x, points.mouthB.y - points.mouthA.y) < 2) return "두 입꼬리 점이 겹쳐 있어요.";
  return null;
}

/** 결과 요약(aria-live). */
export function faceMatchResultSummary(report: FaceMatchReport): string {
  const ranked = report.categories.filter((category) => category.status === "ranked").map((category) => category.label);
  const skipped = report.categories.filter((category) => category.status !== "ranked").map((category) => category.label);
  const head = ranked.length > 0 ? `${ranked.join(" · ")} 후보를 3개씩 골랐어요.` : "미리 고를 만큼 확실한 후보가 없어요.";
  return skipped.length > 0 ? resolveJosa(`${head} ${skipped.join(" · ")}은(는) 측정이 불확실해 미리 고르지 않았어요.`) : head;
}
