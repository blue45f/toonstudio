// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioShadingAssistWiredPanel } from "./StudioShadingAssistWiredPanel";
import { resetStudioShadingLineArtCacheForTest } from "./useStudioShadingLineArt";

import type { StudioShadingCommitOutcome, StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";
import type { StudioShadingImageElement } from "./studio-shading-lineart-reference";
import type { StudioImageDataLike } from "../studio-filters";

import { useI18n } from "@/shared/lib/i18n";

const compose = vi.hoisted(() => vi.fn(async () => ({ dataUrl: "data:image/png;base64,COMPOSITE", layerCount: 1 })));
vi.mock("../studio-fill-reference", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../studio-fill-reference")>()),
  composeStudioFillReferenceImage: compose,
}));

const SIZE = 24;
function raster(paint: (x: number, y: number) => readonly number[] | null): StudioImageDataLike {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const color = paint(x, y);
    if (color) data.set(color, (y * SIZE + x) * 4);
  }
  return { data, width: SIZE, height: SIZE };
}

const TARGET: StudioShadingImageElement = { id: "color", type: "image", src: "data:image/png;base64,COLOR", x: 0, y: 0, width: SIZE, height: SIZE, rotation: 0, name: "밑색" };
const LINE: StudioShadingImageElement = { id: "line", type: "image", src: "data:image/png;base64,LINE", x: 0, y: 0, width: SIZE, height: SIZE, rotation: 0, name: "펜선", fillReference: true };
const decodeSource = vi.fn(async (src: string) => (src.endsWith("COMPOSITE") ? raster((_, y) => (y === 12 ? [10, 10, 10, 255] : null)) : raster(() => [90, 110, 170, 255])));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resetStudioShadingLineArtCacheForTest();
  compose.mockClear();
  decodeSource.mockClear();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch는 쓰지 않아요"))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("StudioShadingAssistWiredPanel — 선화 참조(REA 10회차)", () => {
  it("문서 레이어가 없으면 선화를 읽지 않고 안내만 보인다", async () => {
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={vi.fn(() => ({ ok: true, kind: "layers" }) as const)} decodeSource={decodeSource} />);
    expect(screen.getByText("선화 레이어를 '참조'로 두면 선으로 나뉜 부위를 따로 둥글게 읽어요.")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(compose).not.toHaveBeenCalled();
  });

  it("참조 선화로 부위를 나눠 미리보기·커밋에 쓰고, 성공 문구에 참고한 선화를 적는다(fetch 0회)", async () => {
    const onCommitShading = vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: true, kind: "layers" }));
    render(
      <StudioShadingAssistWiredPanel
        selected={TARGET}
        onCommitShading={onCommitShading}
        decodeSource={decodeSource}
        encodePng={() => "data:image/png;base64,OUT"}
        shadingLayers={{ elements: [TARGET, LINE], groups: [] }}
      />,
    );
    expect(screen.getByText("선화: 펜선")).toBeTruthy();
    await screen.findByText("선화로 부위 2곳을 나눴어요.");
    expect(screen.getByRole("slider", { name: "부위 나누기 세기" }).getAttribute("aria-valuetext")).toBe("부위 나누기 50%");
    fireEvent.click(screen.getByRole("button", { name: "명암 레이어 만들기" }));
    await waitFor(() => expect(onCommitShading).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/선화 '펜선'도 참고했어요\./u)).toBeTruthy();
    expect(compose).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("선화를 읽는 중에 누르면 넣지 않고 잠시 뒤 다시 누르라고 알린다", async () => {
    const onCommitShading = vi.fn(() => ({ ok: true, kind: "layers" }) as const);
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={onCommitShading} decodeSource={decodeSource} shadingLayers={{ elements: [TARGET, LINE], groups: [] }} />);
    await screen.findByText("선화를 읽는 중…");
    fireEvent.click(screen.getByRole("button", { name: "명암 레이어 만들기" }));
    expect(await screen.findByText("선화가 바뀌었어요. 잠시 뒤 다시 눌러 주세요.")).toBeTruthy();
    expect(onCommitShading).not.toHaveBeenCalled();
  });
});
