// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_GLITCH_FX, DEFAULT_VIGNETTE_FX } from "../filter/studio-filter-pack";
import { StudioImageAdjustmentsPanel } from "../workspace/StudioImageAdjustmentsPanel";

import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { El, ImageEl } from "../studio-element-model";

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

  it("필터 메뉴와 스마트 필터로 넣은 효과도 복사하고, 붙여넣기와 전체 초기화에서 함께 지운다", async () => {
    const effects: Partial<ImageFilterFields> = {
      noise: 20, noiseSeed: 7,
      glitchFx: { ...DEFAULT_GLITCH_FX }, vignetteFx: { ...DEFAULT_VIGNETTE_FX },
      smartFilters: { version: 1, entries: [{ id: "warm", engine: "brightness-contrast", enabled: true, params: { brightness: 0.2 } }] },
    };
    const onPatch = vi.fn<(patch: Partial<El>) => void>();
    const onSetFilterClipboard = vi.fn();
    render(
      <StudioImageAdjustmentsPanel
        selected={{ ...dummyImageEl, ...effects }}
        filterClipboard={{ contrast: 12 }}
        onSetFilterClipboard={onSetFilterClipboard}
        onPatch={onPatch}
        effectFavoriteState={{ version: 1, favorites: [], recent: [] }}
        onToggleEffectFavorite={vi.fn()}
        onRememberEffectRecent={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByText("필터 복사", {}, { timeout: 10_000 }));
    expect(onSetFilterClipboard).toHaveBeenCalledWith(effects);

    const left = () => {
      const patched = { ...effects, ...onPatch.mock.lastCall?.[0] };
      return Object.entries(patched).filter(([, value]) => value !== undefined).map(([key]) => key);
    };
    fireEvent.click(screen.getByText("전체 초기화"));
    expect(left()).toEqual([]);
    fireEvent.click(screen.getByText("붙여넣기"));
    expect(left()).toEqual(["contrast"]);
  }, 20_000);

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
