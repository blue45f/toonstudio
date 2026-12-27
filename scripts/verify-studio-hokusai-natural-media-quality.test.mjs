import { describe, expect, it } from "vitest";

import {
  DEFAULT_TIMEOUT_MILLISECONDS,
  MAXIMUM_TIMEOUT_MILLISECONDS,
  MINIMUM_TIMEOUT_MILLISECONDS,
  resolveHokusaiQualityTimeoutMs,
} from "./verify-studio-hokusai-natural-media-quality.mjs";

describe("resolveHokusaiQualityTimeoutMs", () => {
  it("유효 범위(60초~1800초) 내 정수 타임아웃만 그대로 수용한다", () => {
    expect(resolveHokusaiQualityTimeoutMs(undefined)).toBe(DEFAULT_TIMEOUT_MILLISECONDS);
    expect(resolveHokusaiQualityTimeoutMs("")).toBe(DEFAULT_TIMEOUT_MILLISECONDS);
    expect(resolveHokusaiQualityTimeoutMs("60000")).toBe(MINIMUM_TIMEOUT_MILLISECONDS);
    expect(resolveHokusaiQualityTimeoutMs("450000")).toBe(450_000);
    expect(resolveHokusaiQualityTimeoutMs("1800000")).toBe(MAXIMUM_TIMEOUT_MILLISECONDS);
  });

  it("하한 미만이거나 상한을 초과한 과도한 값(예: 86400000ms)은 기본 타임아웃으로 돌린다", () => {
    expect(resolveHokusaiQualityTimeoutMs("59999")).toBe(DEFAULT_TIMEOUT_MILLISECONDS);
    expect(resolveHokusaiQualityTimeoutMs("86400000")).toBe(DEFAULT_TIMEOUT_MILLISECONDS);
    expect(resolveHokusaiQualityTimeoutMs("1800001")).toBe(DEFAULT_TIMEOUT_MILLISECONDS);
    expect(resolveHokusaiQualityTimeoutMs("120000ms")).toBe(DEFAULT_TIMEOUT_MILLISECONDS);
  });
});
