import { describe, expect, it, vi } from "vitest";

import {
  EducationCanvasError,
  formatCanvasFeedbackComment,
  isCanvasBaseUrl,
  isCanvasId,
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
