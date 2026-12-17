/**
 * education-canvas.client.ts — Canvas LMS 과제 제출 코멘트·루브릭 평가 클라이언트(순수 함수 + 주입 가능한 fetch).
 *
 * ToonStudio에서 채점한 피드백(5축 루브릭 점수·등급·코멘트)을 Canvas
 * 과제 제출에 코멘트로 보내고, 루브릭 기준 매핑이 있으면 기준별
 * 점수(rubric_assessment)도 같은 Canvas API 호출로 함께 보낸다.
 * Canvas API는 REST + Bearer 토큰 방식이다. rubric_assessment를
 * 보내려면 Canvas 루브릭의 기준(criterion) 식별자 매핑이 필요하고,
 * 기준 만점에 비례해 ToonStudio 1~5점 점수를 환산한다.
 * rubric_assessment를 보내려면 채점 권한(manage grades)이 필요하다.
 *
 * 엔드포인트: PUT /api/v1/courses/:course_id/assignments/:assignment_id/submissions/:user_id
 * 본문: comment[text_comment], comment[group_comment]=false (개별 제출 코멘트),
 *   rubric_assessment[<criterion_id>][points], rubric_assessment[<criterion_id>][comments].
 * 본문은 application/x-www-form-urlencoded로 보낸다(Canvas가 확실히 받는 형식).
 */

import type {
  EducationRubricAxis,
  EducationRubricGrade,
  EducationRubricScoreMap,
} from "./education.policy";
import { isPublicHttpsUrl } from "@toonstudio/contracts/public-https-url";

import { EDUCATION_RUBRIC_AXES } from "./education.policy";

export class EducationCanvasError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EducationCanvasError";
    this.code = code;
  }
}

type FetchImpl = typeof fetch;
const FETCH_TIMEOUT_MS = 10_000;
const CANVAS_ID_PATTERN = /^\d{1,19}$/u;
const CANVAS_BASE_URL_PATTERN = /^https:\/\/[^/?#]+$/u;
const CANVAS_COMMENT_MAX_LENGTH = 4000;
/** Canvas 루브릭 기준 식별자 — 공백 없는 문자열(예: 1234_5678). */
const CANVAS_CRITERION_ID_PATTERN = /^\S{1,128}$/u;
const CANVAS_RUBRIC_POINTS_MIN = 0.5;
const CANVAS_RUBRIC_POINTS_MAX = 100;

/** 5축 루브릭 축 라벨 — 웹 classroom-critique-catalog의 labelKo와 같다. */
export const EDUCATION_CANVAS_RUBRIC_AXIS_LABELS_KO: Readonly<
  Record<EducationRubricAxis, string>
> = {
  "direction-composition": "연출 · 구성",
  "perspective-anatomy": "투시 · 인체",
  "lineart-pressure": "선화 · 필압",
  "balloon-readability": "말풍선 · 가독성",
  "finish-polish": "마감 · 완성도",
};

export interface CanvasFeedbackCommentInput {
  readonly scores: EducationRubricScoreMap;
  readonly totalScore: number;
  readonly grade: EducationRubricGrade;
  readonly feedback: string;
}

/**
 * 채점 결과를 Canvas 코멘트 본문으로 만든다. 5축 점수·합계·등급을
 * 사람이 읽는 형태로 담고, 강사 코멘트가 있으면 뒤에 붙인다.
 */
export function formatCanvasFeedbackComment(
  input: CanvasFeedbackCommentInput,
): string {
  const axisLine = EDUCATION_RUBRIC_AXES.map(
    (axis) =>
      `${EDUCATION_CANVAS_RUBRIC_AXIS_LABELS_KO[axis]} ${input.scores[axis]}/5`,
  ).join(" · ");
  const lines = [
    `[ToonStudio 피드백] 등급 ${input.grade} · 합계 ${input.totalScore}/25점`,
    axisLine,
  ];
  const feedback = input.feedback.trim();
  if (feedback) lines.push(feedback);
  return lines.join("\n");
}

export function isCanvasId(value: unknown): value is string {
  return typeof value === "string" && CANVAS_ID_PATTERN.test(value);
}

export function isCanvasBaseUrl(value: unknown): value is string {
  // Bearer 토큰을 붙여 서버가 호출하므로 사설·루프백·자격증명·임의 포트
  // 주소는 받지 않는다. 경로는 기존처럼 호스트만 허용한다.
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 200 &&
    CANVAS_BASE_URL_PATTERN.test(value) &&
    isPublicHttpsUrl(value) &&
    !new URL(value).port
  );
}

export function isCanvasCriterionId(value: unknown): value is string {
  return typeof value === "string" && CANVAS_CRITERION_ID_PATTERN.test(value);
}

export function isCanvasRubricPointsPossible(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= CANVAS_RUBRIC_POINTS_MIN &&
    value <= CANVAS_RUBRIC_POINTS_MAX
  );
}

export interface CanvasRubricAssessmentEntry {
  /** Canvas 루브릭 기준 식별자. */
  readonly criterionId: string;
  /** 기준 만점에 비례해 환산한 점수(소수 1자리). */
  readonly points: number;
  /** 기준별 코멘트(축 라벨 + ToonStudio 점수). */
  readonly comment: string;
}

export interface CanvasRubricMappingInput {
  readonly axis: EducationRubricAxis;
  readonly criterionId: string;
  /** Canvas 기준의 만점. ToonStudio 1~5점 점수를 이 만점에 비례해 환산한다. */
  readonly pointsPossible: number;
}

/**
 * 5축 점수와 기준 매핑으로 Canvas rubric_assessment 항목을 만든다.
 * 매핑된 축만 포함하고, 점수는 기준 만점에 비례해 소수 1자리로
 * 환산한다(만점 5면 ToonStudio 점수 그대로). 축 순서는 고정한다.
 */
export function buildCanvasRubricAssessment(
  scores: EducationRubricScoreMap,
  mappings: readonly CanvasRubricMappingInput[],
): CanvasRubricAssessmentEntry[] {
  const byAxis = new Map(mappings.map((mapping) => [mapping.axis, mapping]));
  return EDUCATION_RUBRIC_AXES.flatMap((axis) => {
    const mapping = byAxis.get(axis);
    if (!mapping) return [];
    if (!isCanvasCriterionId(mapping.criterionId)) return [];
    if (!isCanvasRubricPointsPossible(mapping.pointsPossible)) return [];
    const score = scores[axis];
    const points =
      Math.round((score / 5) * mapping.pointsPossible * 10) / 10;
    return [
      {
        criterionId: mapping.criterionId,
        points,
        comment: `${EDUCATION_CANVAS_RUBRIC_AXIS_LABELS_KO[axis]} ${score}/5`,
      },
    ];
  });
}

export interface SendCanvasSubmissionCommentInput {
  readonly baseUrl: string;
  readonly apiToken: string;
  readonly courseId: string;
  readonly assignmentId: string;
  readonly userId: string;
  readonly textComment: string;
  /** 있으면 같은 호출로 rubric_assessment도 함께 보낸다. 없으면 코멘트만 보낸다. */
  readonly rubricAssessment?: readonly CanvasRubricAssessmentEntry[];
}

export interface CanvasSubmissionCommentResult {
  /** Canvas가 돌려준 코멘트 식별자. 응답에 없으면 null이다. */
  readonly commentId: string | null;
}

/**
 * Canvas 과제 제출에 코멘트 1개를 보낸다. 성공하면 Canvas 코멘트
 * 식별자를 돌려준다. 네트워크·거절·응답 파싱 실패는
 * EducationCanvasError로 바꾼다(토큰·본문은 오류에 넣지 않는다).
 */
export async function sendCanvasSubmissionComment(
  input: SendCanvasSubmissionCommentInput,
  fetchImpl: FetchImpl = fetch,
): Promise<CanvasSubmissionCommentResult> {
  if (!isCanvasBaseUrl(input.baseUrl)) {
    throw new EducationCanvasError(
      "canvas_invalid_base_url",
      "Canvas 주소가 올바르지 않아요.",
    );
  }
  if (
    !isCanvasId(input.courseId) ||
    !isCanvasId(input.assignmentId) ||
    !isCanvasId(input.userId)
  ) {
    throw new EducationCanvasError(
      "canvas_invalid_id",
      "Canvas 과정·과제·사용자 식별자는 숫자여야 해요.",
    );
  }
  if (
    typeof input.apiToken !== "string" ||
    !input.apiToken ||
    input.apiToken.length > 1024
  ) {
    throw new EducationCanvasError(
      "canvas_invalid_token",
      "Canvas API 토큰이 올바르지 않아요.",
    );
  }
  const textComment = input.textComment.trim();
  if (!textComment || textComment.length > CANVAS_COMMENT_MAX_LENGTH) {
    throw new EducationCanvasError(
      "canvas_invalid_comment",
      "Canvas에 보낼 피드백이 비어 있거나 너무 길어요.",
    );
  }
  const rubricAssessment = input.rubricAssessment ?? [];
  for (const entry of rubricAssessment) {
    if (
      !isCanvasCriterionId(entry.criterionId) ||
      typeof entry.points !== "number" ||
      !Number.isFinite(entry.points) ||
      entry.points < 0 ||
      entry.points > CANVAS_RUBRIC_POINTS_MAX ||
      typeof entry.comment !== "string" ||
      !entry.comment.trim() ||
      entry.comment.length > CANVAS_COMMENT_MAX_LENGTH
    ) {
      throw new EducationCanvasError(
        "canvas_invalid_rubric_assessment",
        "Canvas 루브릭 평가가 올바르지 않아요.",
      );
    }
  }
  const url =
    `${input.baseUrl}/api/v1/courses/${input.courseId}` +
    `/assignments/${input.assignmentId}/submissions/${input.userId}`;
  const body = new URLSearchParams();
  body.set("comment[text_comment]", textComment);
  body.set("comment[group_comment]", "false");
  for (const entry of rubricAssessment) {
    body.set(
      `rubric_assessment[${entry.criterionId}][points]`,
      String(entry.points),
    );
    body.set(
      `rubric_assessment[${entry.criterionId}][comments]`,
      entry.comment,
    );
  }
  let response: Response;
  try {
    response = await fetchImpl(url, {
      redirect: "error",
      method: "PUT",
      headers: {
        Authorization: `Bearer ${input.apiToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new EducationCanvasError(
      "canvas_unreachable",
      "Canvas에 연결하지 못했어요.",
    );
  }
  if (!response.ok) {
    throw new EducationCanvasError(
      "canvas_error",
      `Canvas가 요청을 거절했어요. (HTTP ${response.status})`,
    );
  }
  let payload: unknown;
  try {
    payload = (await response.json()) as unknown;
  } catch {
    throw new EducationCanvasError(
      "canvas_error",
      "Canvas 응답을 읽지 못했어요.",
    );
  }
  return { commentId: extractCanvasCommentId(payload) };
}

function extractCanvasCommentId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const comments = (payload as { submission_comments?: unknown })
    .submission_comments;
  if (!Array.isArray(comments) || comments.length === 0) return null;
  const last = comments[comments.length - 1] as { id?: unknown };
  if (!last || typeof last !== "object") return null;
  const id = (last as { id?: unknown }).id;
  if (typeof id === "number" && Number.isInteger(id)) return String(id);
  if (typeof id === "string" && id) return id;
  return null;
}
