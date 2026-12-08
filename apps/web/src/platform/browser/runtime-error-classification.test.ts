import { describe, expect, it } from "vitest";

import { classifyRuntimeError } from "./runtime-error-classification";

describe("runtime error classification", () => {
  it("keeps chunk and network recovery synchronous", () => {
    expect(classifyRuntimeError(new Error("Failed to fetch dynamically imported module")).type).toBe("chunk_load");
    expect(classifyRuntimeError(new Error("Failed to fetch dynamically imported module")).requiresManualReload).not.toBe(true);
    expect(classifyRuntimeError(new Error("NetworkError: Failed to fetch")).type).toBe("network");
  });

  it.each([
    "Unable to preload CSS for /assets/StudioDrawingClarityBar.css",
    "Loading CSS chunk workspace failed.",
  ])("스타일 파일 실패는 편집 중 비상 저장을 끊지 않는 수동 복구로 분류한다: %s", (message) => {
    expect(classifyRuntimeError(new Error(message))).toMatchObject({ type: "chunk_load", requiresManualReload: true });
  });

  it("recognizes explicit browser capability failures without loading diagnostics", () => {
    expect(classifyRuntimeError(new TypeError("WebGPU is not supported in this environment")).type).toBe("compatibility");
  });

  it("does not turn application method failures into a browser wall", () => {
    expect(classifyRuntimeError(new TypeError("target_0.park is not a function")).type).toBe("general");
  });
});
