// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SkeletonPreview } from "./StudioVrmPhotoPoseSkeletonPreview";
import type { StudioVrmPhotoHandInferenceResult } from "./studio-vrm-photo-hand";

const hands: StudioVrmPhotoHandInferenceResult = {
  status: "not-detected", detections: [], detectedSides: [], ambiguousSides: [], fingerEdits: {}, warnings: [],
};

describe("사진 골격 미리보기", () => {
  it("같은 문서의 Blob 사진만 HTML 이미지로 표시하고 SVG는 골격만 담당한다", () => {
    const url = `blob:${window.location.origin}/preview-test`;
    const { container, rerender } = render(<SkeletonPreview landmarks={[]} hands={hands} imageUrl={url} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(url);
    expect(container.querySelector("svg image")).toBeNull();
    expect(container.querySelector("svg rect")).not.toBeNull();
    for (const invalid of ["", "https://example.invalid/photo.jpg", "blob:https://example.invalid/preview", "not-a-url"]) {
      rerender(<SkeletonPreview landmarks={[]} hands={hands} imageUrl={invalid} />);
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("svg")).not.toBeNull();
    }
  });
});
