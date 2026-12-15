// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dGlbTexturePaintPanel } from "./StudioBg3dGlbTexturePaintPanel";
import {
  DEFAULT_STUDIO_BG3D_TEXTURE_PAINT_BRUSH,
  type StudioBg3dTexturePaintBrush,
} from "./studio-bg3d-texture-paint";
import type { StudioBg3dGlbPaintability } from "./studio-bg3d-glb-texture-paint";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";

afterEach(() => {
  cleanup();
});

const PAINTABLE: StudioBg3dGlbPaintability = {
  status: "paintable",
  message: "이 모델의 텍스처에 직접 그릴 수 있어요.",
  targets: [
    {
      targetKey: "mesh-0",
      meshOrdinal: 0,
      meshIndex: 0,
      primitiveIndex: 0,
      materialIndex: 0,
      textureIndex: 0,
      imageIndex: 0,
      skinned: true,
      wrapRepeat: true,
    },
  ],
  meshPrimitiveCount: 1,
  texturedPrimitiveCount: 1,
  skinCount: 1,
};

const INSTANCE: BgCustomModelInstance = {
  id: "model-1",
  modelId: "tripo-h31-rigged-character",
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
};

function renderPanel(overrides: Partial<Parameters<typeof StudioBg3dGlbTexturePaintPanel>[0]> = {}) {
  const brush: StudioBg3dTexturePaintBrush = { ...DEFAULT_STUDIO_BG3D_TEXTURE_PAINT_BRUSH };
  return render(
    <StudioBg3dGlbTexturePaintPanel
      instance={INSTANCE}
      paintability={PAINTABLE}
      paintActive={false}
      onPaintActiveChange={() => undefined}
      brush={brush}
      onBrushChange={() => undefined}
      activeTargetKey="mesh-0"
      onActiveTargetChange={() => undefined}
      onPaintChange={vi.fn()}
      {...overrides}
    />,
  );
}

describe("StudioBg3dGlbTexturePaintPanel 얼굴 가이드", () => {
  it("가이드는 기본적으로 꺼져 있고 토글로 눈·코·입 참고 표시를 켤 수 있다", () => {
    renderPanel();
    expect(screen.queryByRole("img", { name: /얼굴 영역 가이드/ })).toBeNull();
    const toggle = screen.getByRole("button", { name: "얼굴 가이드 보기" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "얼굴 가이드 숨기기" }).getAttribute("aria-pressed"))
      .toBe("true");
    const guide = screen.getByRole("img", { name: /얼굴 영역 가이드/ });
    expect(guide.tagName.toLowerCase()).toBe("svg");
    expect(guide.textContent).toContain("왼쪽 눈");
    expect(guide.textContent).toContain("오른쪽 눈");
    expect(guide.textContent).toContain("코");
    expect(guide.textContent).toContain("입");
    expect(screen.getByText(/표준 정면 얼굴 배치를 기준으로 한 참고 가이드/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "얼굴 가이드 숨기기" }));
    expect(screen.queryByRole("img", { name: /얼굴 영역 가이드/ })).toBeNull();
  });

  it("가이드를 켜고 꺼도 그린 획 상태는 바뀌지 않는다", () => {
    const onPaintChange = vi.fn();
    renderPanel({ onPaintChange });
    fireEvent.click(screen.getByRole("button", { name: "얼굴 가이드 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "얼굴 가이드 숨기기" }));
    expect(onPaintChange).not.toHaveBeenCalled();
  });

  it("그릴 수 없는 모델에서는 가이드 토글이 열리지 않는다", () => {
    renderPanel({
      paintability: {
        ...PAINTABLE,
        status: "no-texture",
        message: "이 모델에는 칠할 기본 색상 텍스처가 없어요.",
        targets: [],
      },
    });
    expect(screen.queryByRole("button", { name: /얼굴 가이드/ })).toBeNull();
    expect(screen.getByText(/이 모델은 표면에 그릴 수 없어요/)).toBeTruthy();
  });
});
