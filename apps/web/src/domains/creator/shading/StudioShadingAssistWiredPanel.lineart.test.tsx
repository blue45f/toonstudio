// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requestStudioShadingAssistOpen, takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";
import { StudioShadingAssistWiredPanel } from "./StudioShadingAssistWiredPanel";
import { resetStudioShadingLineArtCacheForTest } from "./useStudioShadingLineArt";

import type { StudioShadingCommitOutcome, StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";
import type { StudioShadingImageElement } from "./studio-shading-lineart-reference";
import type { StudioImageDataLike } from "../studio-filters";

import { useI18n } from "@/shared/lib/i18n";

const compose = vi.hoisted(() => vi.fn(async (input: { width: number; height: number }) => {
  // 작업 해상도에 바로 합성한 선화: 가운데 가로선 하나.
  const data = new Uint8ClampedArray(input.width * input.height * 4);
  for (let x = 0; x < input.width; x += 1) data.set([10, 10, 10, 255], (12 * input.width + x) * 4);
  return { data, width: input.width, height: input.height };
}));
vi.mock("./studio-shading-lineart-compose", () => ({ composeStudioShadingLineArtReference: compose }));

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
const decodeSource = vi.fn(async (_src: string) => raster(() => [90, 110, 170, 255]));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resetStudioShadingLineArtCacheForTest();
  compose.mockClear();
  decodeSource.mockClear();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch는 쓰지 않아요"))));
});

afterEach(() => {
  takeStudioShadingAssistRequest();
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
    // 대상 자연 크기(24²)에서 작업 해상도로 바로 합성한다(PNG·data URL 왕복 없음, 대상 src는 다시 디코드하지 않는다).
    expect(compose.mock.calls[0]?.[0]).toMatchObject({ width: SIZE, height: SIZE, targetNatural: { width: SIZE, height: SIZE } });
    expect(decodeSource.mock.calls.every(([src]) => src === TARGET.src)).toBe(true);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("선화를 읽는 중에는 커밋 단추가 꺼지고, 다 읽으면 켜진다", async () => {
    const onCommitShading = vi.fn(() => ({ ok: true, kind: "layers" }) as const);
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={onCommitShading} decodeSource={decodeSource} shadingLayers={{ elements: [TARGET, LINE], groups: [] }} />);
    await screen.findByText("선화를 읽는 중…");
    const button = screen.getByRole("button", { name: "명암 레이어 만들기" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onCommitShading).not.toHaveBeenCalled();
    await screen.findByText("선화로 부위 2곳을 나눴어요.");
    expect(button.disabled).toBe(false);
  });

  it("대상 그림 디코드가 실패하면 끝없이 읽는 중이 아니라 선화 없이 계산한다고 알리고 커밋을 막지 않는다", async () => {
    const failing = vi.fn(async () => {
      throw new Error("decode failed");
    });
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={vi.fn(() => ({ ok: true, kind: "layers" }) as const)} decodeSource={failing} shadingLayers={{ elements: [TARGET, LINE], groups: [] }} />);
    expect(await screen.findByText("그림 픽셀을 읽지 못해 선화 없이 계산해요. 그림 레이어를 다시 선택해 보세요.")).toBeTruthy();
    expect(screen.queryByText("선화를 읽는 중…")).toBeNull();
    expect((screen.getByRole("button", { name: "명암 레이어 만들기" }) as HTMLButtonElement).disabled).toBe(false);
    expect(compose).not.toHaveBeenCalled();
  });

  it("형태 지정 없는 열기 요청(확장 도구 카드)은 선화 참조 줄에 초점을 두고 안내를 남긴다", async () => {
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={vi.fn(() => ({ ok: true, kind: "layers" }) as const)} decodeSource={decodeSource} shadingLayers={{ elements: [TARGET, LINE], groups: [] }} />);
    requestStudioShadingAssistOpen(null);
    expect(await screen.findByText("자동 명암을 열었어요. 선화 레이어를 '참조'로 두면 선으로 부위를 나눠 읽어요.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.getAttribute("data-studio-shading-lineart")).toBe("true"));
  });
});
