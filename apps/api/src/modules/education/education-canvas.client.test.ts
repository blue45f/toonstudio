import { describe, expect, it, vi } from "vitest";

import {
  buildCanvasRubricAssessment,
  EducationCanvasError,
  formatCanvasFeedbackComment,
  isCanvasBaseUrl,
  isCanvasCriterionId,
  isCanvasId,
  isCanvasRubricPointsPossible,
  sendCanvasSubmissionComment,
} from "./education-canvas.client";

const SCORES = {
  "direction-composition": 4,
  "perspective-anatomy": 4,
  "lineart-pressure": 5,
  "balloon-readability": 4,
  "finish-polish": 4,
} as const;

describe("formatCanvasFeedbackComment", () => {
  it("등급·합계·5축 점수·강사 코멘트를 한 본문으로 만든다", () => {
    const comment = formatCanvasFeedbackComment({
      scores: SCORES,
      totalScore: 21,
      grade: "A",
      feedback: "컷 간 여백을 더 넓혀 보세요.",
    });
    expect(comment).toContain("[ToonStudio 피드백] 등급 A · 합계 21/25점");
    expect(comment).toContain("연출 · 구성 4/5");
    expect(comment).toContain("투시 · 인체 4/5");
    expect(comment).toContain("선화 · 필압 5/5");
    expect(comment).toContain("말풍선 · 가독성 4/5");
    expect(comment).toContain("마감 · 완성도 4/5");
    expect(comment).toContain("컷 간 여백을 더 넓혀 보세요.");
  });

  it("강사 코멘트가 없으면 점수만 담는다", () => {
    const comment = formatCanvasFeedbackComment({
      scores: SCORES,
      totalScore: 21,
      grade: "A",
      feedback: "   ",
    });
    expect(comment.split("\n")).toHaveLength(2);
  });
});

describe("isCanvasId / isCanvasBaseUrl", () => {
  it("Canvas 식별자는 숫자만 허용한다", () => {
    expect(isCanvasId("123")).toBe(true);
    expect(isCanvasId("123abc")).toBe(false);
    expect(isCanvasId("")).toBe(false);
    expect(isCanvasId(123)).toBe(false);
  });

  it("Canvas 주소는 https 호스트만 허용한다", () => {
    expect(isCanvasBaseUrl("https://school.instructure.com")).toBe(true);
    expect(isCanvasBaseUrl("http://school.instructure.com")).toBe(false);
    expect(isCanvasBaseUrl("https://school.instructure.com/path")).toBe(false);
    expect(isCanvasBaseUrl("https://school.instructure.com?x=1")).toBe(false);
    expect(isCanvasBaseUrl("")).toBe(false);
    expect(isCanvasBaseUrl("https://169.254.169.254")).toBe(false);
    expect(isCanvasBaseUrl("https://localhost")).toBe(false);
    const urlWithUsername = new URL("https://school.instructure.com");
    urlWithUsername.username = "fixture-user";
    expect(isCanvasBaseUrl(urlWithUsername.href)).toBe(false);
    const urlWithPassword = new URL("https://school.instructure.com");
    urlWithPassword.password = "fixture-password";
    expect(isCanvasBaseUrl(urlWithPassword.href)).toBe(false);
    expect(isCanvasBaseUrl("https://school.instructure.com:8443")).toBe(false);
  });
});

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const BASE_INPUT = {
  baseUrl: "https://school.instructure.com",
  apiToken: "canvas-token",
  courseId: "12",
  assignmentId: "34",
  userId: "56",
  textComment: "피드백 본문",
};

describe("sendCanvasSubmissionComment", () => {
  it("Canvas 제출 코멘트 엔드포인트에 폼 본문으로 PUT한다", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, {
        id: 56,
        submission_comments: [{ id: 789, comment: "피드백 본문" }],
      }),
    );
    const result = await sendCanvasSubmissionComment(
      BASE_INPUT,
      fetchImpl as unknown as typeof fetch,
    );
    expect(result.commentId).toBe("789");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit & { body: URLSearchParams },
    ];
    expect(url).toBe(
      "https://school.instructure.com/api/v1/courses/12/assignments/34/submissions/56",
    );
    expect(init.method).toBe("PUT");
    expect(
      (init.headers as Record<string, string>).Authorization,
    ).toBe("Bearer canvas-token");
    expect(init.body.get("comment[text_comment]")).toBe("피드백 본문");
    expect(init.body.get("comment[group_comment]")).toBe("false");
    expect(init.body.toString()).not.toContain("canvas-token");
  });

  it("응답에 코멘트 목록이 없으면 commentId는 null이다", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { id: 56 }));
    const result = await sendCanvasSubmissionComment(
      BASE_INPUT,
      fetchImpl as unknown as typeof fetch,
    );
    expect(result.commentId).toBeNull();
  });

  it("Canvas가 거절하면 canvas_error를 던진다", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, { message: "nope" }));
    await expect(
      sendCanvasSubmissionComment(
        BASE_INPUT,
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      code: "canvas_error",
    });
    try {
      await sendCanvasSubmissionComment(
        BASE_INPUT,
        fetchImpl as unknown as typeof fetch,
      );
    } catch (error) {
      expect((error as Error).message).toContain("HTTP 404");
      expect((error as Error).message).not.toContain("canvas-token");
    }
  });

  it("네트워크 실패는 canvas_unreachable이다", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(
      sendCanvasSubmissionComment(
        BASE_INPUT,
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ code: "canvas_unreachable" });
  });

  it("잘못된 주소·식별자는 fetch 전에 거부한다", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    await expect(
      sendCanvasSubmissionComment(
        { ...BASE_INPUT, baseUrl: "http://school.instructure.com" },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ code: "canvas_invalid_base_url" });
    await expect(
      sendCanvasSubmissionComment(
        { ...BASE_INPUT, courseId: "abc" },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ code: "canvas_invalid_id" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("빈 코멘트는 거부한다", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    await expect(
      sendCanvasSubmissionComment(
        { ...BASE_INPUT, textComment: "  " },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toBeInstanceOf(EducationCanvasError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("isCanvasCriterionId / isCanvasRubricPointsPossible", () => {
  it("Canvas 기준 식별자는 공백 없는 문자열만 허용한다", () => {
    expect(isCanvasCriterionId("1234_5678")).toBe(true);
    expect(isCanvasCriterionId("crit-1")).toBe(true);
    expect(isCanvasCriterionId("")).toBe(false);
    expect(isCanvasCriterionId("a b")).toBe(false);
    expect(isCanvasCriterionId(123)).toBe(false);
  });

  it("기준 만점은 0.5~100 사이의 수만 허용한다", () => {
    expect(isCanvasRubricPointsPossible(5)).toBe(true);
    expect(isCanvasRubricPointsPossible(10)).toBe(true);
    expect(isCanvasRubricPointsPossible(0.5)).toBe(true);
    expect(isCanvasRubricPointsPossible(0)).toBe(false);
    expect(isCanvasRubricPointsPossible(101)).toBe(false);
    expect(isCanvasRubricPointsPossible(Number.NaN)).toBe(false);
    expect(isCanvasRubricPointsPossible("5")).toBe(false);
  });
});

describe("buildCanvasRubricAssessment", () => {
  const MAPPINGS = [
    { axis: "direction-composition" as const, criterionId: "crit-1", pointsPossible: 5 },
    { axis: "perspective-anatomy" as const, criterionId: "crit-2", pointsPossible: 10 },
    { axis: "lineart-pressure" as const, criterionId: "crit-3", pointsPossible: 5 },
  ];

  it("매핑된 축만 기준 만점에 비례해 점수를 환산한다", () => {
    const entries = buildCanvasRubricAssessment(SCORES, MAPPINGS);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toEqual({
      criterionId: "crit-1",
      points: 4,
      comment: "연출 · 구성 4/5",
    });
    // 만점 10인 기준은 4/5점을 8점으로 환산한다.
    expect(entries[1]).toEqual({
      criterionId: "crit-2",
      points: 8,
      comment: "투시 · 인체 4/5",
    });
    expect(entries[2]).toEqual({
      criterionId: "crit-3",
      points: 5,
      comment: "선화 · 필압 5/5",
    });
  });

  it("매핑이 없으면 빈 배열을 돌려준다", () => {
    expect(buildCanvasRubricAssessment(SCORES, [])).toEqual([]);
  });

  it("잘못된 기준 식별자·만점은 제외한다", () => {
    const entries = buildCanvasRubricAssessment(SCORES, [
      { axis: "direction-composition" as const, criterionId: "a b", pointsPossible: 5 },
      { axis: "perspective-anatomy" as const, criterionId: "crit-2", pointsPossible: 0 },
      { axis: "lineart-pressure" as const, criterionId: "crit-3", pointsPossible: 5 },
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.criterionId).toBe("crit-3");
  });

  it("소수 점수는 1자리로 반올림한다", () => {
    const entries = buildCanvasRubricAssessment(SCORES, [
      { axis: "direction-composition" as const, criterionId: "crit-1", pointsPossible: 3 },
    ]);
    // 4/5 * 3 = 2.4
    expect(entries[0]?.points).toBe(2.4);
  });
});

describe("sendCanvasSubmissionComment with rubricAssessment", () => {
  it("코멘트와 rubric_assessment를 같은 PUT 호출로 보낸다", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, {
        id: 56,
        submission_comments: [{ id: 789, comment: "피드백 본문" }],
      }),
    );
    const result = await sendCanvasSubmissionComment(
      {
        ...BASE_INPUT,
        rubricAssessment: [
          { criterionId: "crit-1", points: 4, comment: "연출 · 구성 4/5" },
          { criterionId: "crit-2", points: 8, comment: "투시 · 인체 4/5" },
        ],
      },
      fetchImpl as unknown as typeof fetch,
    );
    expect(result.commentId).toBe("789");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit & { body: URLSearchParams },
    ];
    expect(init.body.get("comment[text_comment]")).toBe("피드백 본문");
    expect(init.body.get("rubric_assessment[crit-1][points]")).toBe("4");
    expect(init.body.get("rubric_assessment[crit-1][comments]")).toBe(
      "연출 · 구성 4/5",
    );
    expect(init.body.get("rubric_assessment[crit-2][points]")).toBe("8");
    expect(init.body.get("rubric_assessment[crit-2][comments]")).toBe(
      "투시 · 인체 4/5",
    );
  });

  it("잘못된 rubric_assessment는 fetch 전에 거부한다", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    await expect(
      sendCanvasSubmissionComment(
        {
          ...BASE_INPUT,
          rubricAssessment: [
            { criterionId: "a b", points: 4, comment: "연출 · 구성 4/5" },
          ],
        },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ code: "canvas_invalid_rubric_assessment" });
    await expect(
      sendCanvasSubmissionComment(
        {
          ...BASE_INPUT,
          rubricAssessment: [
            { criterionId: "crit-1", points: Number.NaN, comment: "x" },
          ],
        },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ code: "canvas_invalid_rubric_assessment" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
