import { describe, expect, it } from "vitest";

import {
  DIVISION_LAYER_FOLDERS,
  canTransitionDivisionSlice,
} from "./production-division";

describe("분업 OS 공유 계약", () => {
  it("폴더명은 서버 정본으로 통일한다", () => {
    expect(DIVISION_LAYER_FOLDERS).toContain("10_BG3D");
    expect(DIVISION_LAYER_FOLDERS).not.toContain("10_BG_3D");
  });

  it("슬라이스 전이는 작업→제출→검수→승인→합본 순서만 허용한다", () => {
    expect(canTransitionDivisionSlice("assigned", "in_progress")).toBe(true);
    expect(canTransitionDivisionSlice("in_progress", "submitted")).toBe(true);
    expect(canTransitionDivisionSlice("submitted", "in_qa")).toBe(true);
    expect(canTransitionDivisionSlice("in_qa", "approved")).toBe(true);
    expect(canTransitionDivisionSlice("in_qa", "retake")).toBe(true);
    expect(canTransitionDivisionSlice("retake", "in_progress")).toBe(true);
    expect(canTransitionDivisionSlice("approved", "stitched")).toBe(true);
    expect(canTransitionDivisionSlice("assigned", "approved")).toBe(false);
    expect(canTransitionDivisionSlice("stitched", "in_progress")).toBe(false);
  });
});
