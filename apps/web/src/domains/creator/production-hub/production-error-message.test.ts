import { describe, expect, it } from "vitest";

import { AppApiError } from "@/platform/api-error";

import { productionErrorMessage } from "./production-error-message";

const FALLBACK_KO = "저장하지 못했어요. 다시 시도해 주세요.";
const FALLBACK_EN = "Could not save. Try again.";

describe("productionErrorMessage", () => {
  it("API 계층 AppApiError의 큐레이션된 사유를 유지한다", () => {
    const cause = new AppApiError("다른 곳에서 내용이 변경됐어요. 최신 상태를 확인해 주세요.", {
      kind: "conflict",
      status: 409,
    });
    expect(productionErrorMessage(cause, FALLBACK_KO)).toBe(
      "다른 곳에서 내용이 변경됐어요. 최신 상태를 확인해 주세요.",
    );
  });

  it("로컬에서 큐레이션 문구로 던진 평범한 Error를 유지한다", () => {
    expect(productionErrorMessage(new Error("선택한 제출 역할이 더 이상 유효하지 않아요."), FALLBACK_KO)).toBe(
      "선택한 제출 역할이 더 이상 유효하지 않아요.",
    );
    expect(productionErrorMessage(new Error("The selected role is no longer valid."), FALLBACK_EN)).toBe(
      "The selected role is no longer valid.",
    );
  });

  it("예상 밖 JS 오류의 영어 원문을 fallback으로 바꾼다", () => {
    expect(productionErrorMessage(new TypeError("Cannot read properties of undefined (reading 'id')"), FALLBACK_KO)).toBe(FALLBACK_KO);
    expect(productionErrorMessage(new TypeError("Failed to fetch"), FALLBACK_EN)).toBe(FALLBACK_EN);
    expect(productionErrorMessage(new SyntaxError("Unexpected token '<' in JSON"), FALLBACK_KO)).toBe(FALLBACK_KO);
    expect(productionErrorMessage(new RangeError("Maximum call stack size exceeded"), FALLBACK_KO)).toBe(FALLBACK_KO);
  });

  it("기계 토큰과 한국어 화면에 섞인 영어 문구를 fallback으로 바꾼다", () => {
    expect(productionErrorMessage(new Error("voice_playback_source_changed"), FALLBACK_KO)).toBe(FALLBACK_KO);
    expect(productionErrorMessage(new Error("network down"), FALLBACK_KO)).toBe(FALLBACK_KO);
    expect(productionErrorMessage(new Error("Request failed with status code 500"), FALLBACK_KO)).toBe(FALLBACK_KO);
  });

  it("Error가 아니거나 빈 메시지면 fallback을 쓴다", () => {
    expect(productionErrorMessage("boom", FALLBACK_KO)).toBe(FALLBACK_KO);
    expect(productionErrorMessage(null, FALLBACK_KO)).toBe(FALLBACK_KO);
    expect(productionErrorMessage(new Error("  "), FALLBACK_KO)).toBe(FALLBACK_KO);
  });
});
