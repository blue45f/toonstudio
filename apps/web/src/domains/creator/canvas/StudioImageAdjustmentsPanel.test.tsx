// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioImageAdjustmentsPanel } from "../workspace/StudioImageAdjustmentsPanel";

import type { ImageEl } from "../studio-element-model";

describe("StudioImageAdjustmentsPanel", () => {
  afterEach(() => {
    cleanup();
  });

  const dummyImageEl: ImageEl = {
    id: "img-1",
    type: "image",
    src: "data:image/png;base64,sample",
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    rotation: 0,
    opacity: 1,
  };

  it("renders with colorMatch section in accordion", () => {
    render(
      <StudioImageAdjustmentsPanel
        selected={dummyImageEl}
        filterClipboard={null}
        onSetFilterClipboard={vi.fn()}
        onPatch={vi.fn()}
        onCommitShading={vi.fn(() => ({ ok: true, kind: "layers" }) as const)}
        effectFavoriteState={{ version: 1, favorites: [], recent: [] }}
        onToggleEffectFavorite={vi.fn()}
        onRememberEffectRecent={vi.fn()}
      />,
    );

    expect(screen.getByText("색감 맞추기")).toBeDefined();
    expect(screen.getByText("자동 명암")).toBeDefined();
  });

  // 의도한 변경(REA 9회차): 자동 명암은 결과를 문서 커밋 한 번으로 넣을 곳(onCommitShading)이 있을 때만 보인다.
  it("hides the auto shading section when the host gives no commit handler", () => {
    render(
      <StudioImageAdjustmentsPanel
        selected={dummyImageEl}
        filterClipboard={null}
        onSetFilterClipboard={vi.fn()}
        onPatch={vi.fn()}
        effectFavoriteState={{ version: 1, favorites: [], recent: [] }}
        onToggleEffectFavorite={vi.fn()}
        onRememberEffectRecent={vi.fn()}
      />,
    );

    expect(screen.getByText("색감 맞추기")).toBeDefined();
    expect(screen.queryByText("자동 명암")).toBeNull();
  });
});
