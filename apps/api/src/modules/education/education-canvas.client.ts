/**
 * education-canvas.client.ts — Canvas LMS 과제 제출 코멘트 클라이언트(순수 함수 + 주입 가능한 fetch).
 *
 * ToonStudio에서 채점한 피드백(5축 루브릭 점수·등급·코멘트)을 Canvas
 * 과제 제출에 코멘트로 보낸다. Canvas API는 REST + Bearer 토큰 방식이다.
 * 5축 루브릭 점수를 Canvas 루브릭 평가(rubric_assessment)로 보내는
 * 것은 별도 과제다 — Canvas 루브릭의 기준(criterion) 식별자 매핑이
 * 먼저 필요하기 때문이다. 점수는 코멘트 본문에 사람이 읽는 형태로 담는다.
 *
 * 엔드포인트: PUT /api/v1/courses/:course_id/assignments/:assignment_id/submissions/:user_id
 * 본문: comment[text_comment], comment[group_comment]=false (개별 제출 코멘트).
 * 본문은 application/x-www-form-urlencoded로 보낸다(Canvas가 확실히 받는 형식).
 */

import type {
  EducationRubricAxis,
  EducationRubricGrade,
  EducationRubricScoreMap,
} from "./education.policy";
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
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 200 &&
    CANVAS_BASE_URL_PATTERN.test(value)
  );
}

export interface SendCanvasSubmissionCommentInput {
  readonly baseUrl: string;
  readonly apiToken: string;
  readonly courseId: string;
  readonly assignmentId: string;
  readonly userId: string;
  readonly textComment: string;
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
  const url =
    `${input.baseUrl}/api/v1/courses/${input.courseId}` +
    `/assignments/${input.assignmentId}/submissions/${input.userId}`;
  const body = new URLSearchParams();
  body.set("comment[text_comment]", textComment);
  body.set("comment[group_comment]", "false");
  let response: Response;
  try {
    response = await fetchImpl(url, {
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
