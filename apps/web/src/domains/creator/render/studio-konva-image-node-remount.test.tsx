// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudioKonvaImageNode } from "../StudioKonvaImageNode";

import { clearStudioRasterPictureStore } from "./studio-raster-picture-store";

import type { ImageEl } from "../studio-element-model";

const drawn = vi.hoisted(() => ({ images: [] as unknown[] }));
vi.mock("react-konva/lib/ReactKonvaCore", () => ({
  Image: ({ image }: { image: unknown }) => { drawn.images.push(image); return null; },
}));

class LoadingImage {
  static made: LoadingImage[] = [];
  complete = false;
  height = 48;
  naturalHeight = 48;
  naturalWidth = 64;
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;
  removeAttribute = vi.fn();
  src = "";
  width = 64;
  constructor() { LoadingImage.made.push(this); }
}

const node = (overrides: Partial<ImageEl> = {}) => (
  <StudioKonvaImageNode
    autoFitFrames={null}
    draggable
    el={{ height: 48, id: "image-1", rotation: 0, src: "data:image/png;base64,a", type: "image", width: 64, x: 0, y: 0, ...overrides } as ImageEl}
    innerRef={vi.fn()}
    onChange={vi.fn()}
    onSelect={vi.fn()}
  />
);

beforeEach(() => {
  drawn.images = [];
  LoadingImage.made = [];
  vi.stubGlobal("Image", LoadingImage);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    { drawImage: vi.fn(), scale: vi.fn(), translate: vi.fn() } as unknown as RenderingContext as never,
  );
});
afterEach(() => { cleanup(); clearStudioRasterPictureStore(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

for (const flipped of [false, true]) {
  it(`GPU 표면에서 돌아와 새로 생긴 노드는 그림을 다시 읽기 전에 이미 그린다${flipped ? " (뒤집은 그림)" : ""}`, () => {
    const first = render(node({ flipped }));
    expect(drawn.images).toHaveLength(0);
    const image = LoadingImage.made[0]!;
    image.complete = true;
    act(() => image.onload?.());
    first.unmount();
    drawn.images = [];

    render(node({ flipped }));
    expect(drawn.images.length).toBeGreaterThan(0);
    if (flipped) expect(drawn.images[0]).toBeInstanceOf(HTMLCanvasElement);
    else expect(drawn.images[0]).toBe(image);
    expect(LoadingImage.made).toHaveLength(1);
  });
}
