// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioReviewCompareDisplay } from "./StudioReviewCompareDisplay";
import type { StudioVirtualSpaceReviewPreview } from "./studio-virtual-space-review-preview";

afterEach(cleanup);

function makePreview(sha256: string): StudioVirtualSpaceReviewPreview {
  return {
    ordinal: 0,
    sha256,
    byteLength: 1024,
    mediaType: "image/png",
    url: "https://example.invalid/preview.png",
    expiresAt: Date.now() + 60_000,
    mapping: {
      status: "mapped",
      version: 1,
      sourceServerRevision: 1,
      sourceContentDigest: "c".repeat(64),
      page: {
        id: "page-1",
        ordinal: 0,
        width: 800,
        height: 1200,
        renderWidth: 800,
        renderHeight: 1200,
        frames: [],
        elements: [],
      },
    },
  };
}

describe("StudioReviewCompareDisplay — 커튼 와이프 모드", () => {
  it("같은 크기 페이지 비교 시 커튼 와이프 슬라이더로 전/후 클립 분할을 조절한다", () => {
    const left = makePreview("a".repeat(64));
    const right = makePreview("b".repeat(64));
    render(<StudioReviewCompareDisplay left={left} right={right} linked />);

    const wipeBtn = screen.getByRole("button", { name: "커튼 와이프" });
    fireEvent.click(wipeBtn);

    const slider = screen.getByTestId("review-compare-wipe-slider") as HTMLInputElement;
    expect(slider.value).toBe("50");
    fireEvent.change(slider, { target: { value: "25" } });
    expect(slider.value).toBe("25");
    expect(screen.getByRole("region", { name: "커튼 분할 비교" })).toBeTruthy();
  });
});
