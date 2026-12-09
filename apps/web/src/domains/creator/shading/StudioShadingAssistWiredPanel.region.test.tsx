// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyStudioShadingCommit } from "./studio-shading-layer-commit-plan";
import { takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";
import { DEFAULT_STUDIO_SHADING_REGION } from "./studio-shading-region-mask";
import { StudioShadingAssistWiredPanel } from "./StudioShadingAssistWiredPanel";
import { StudioShadingRegionControls } from "./StudioShadingRegionControls";
import { resetStudioShadingLineArtCacheForTest } from "./useStudioShadingLineArt";

import type { StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";
import type { StudioShadingImageElement } from "./studio-shading-lineart-reference";
import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";

import { useI18n } from "@/shared/lib/i18n";

const SIZE = 24;
const TARGET: StudioShadingImageElement = {
  id: "color", type: "image", src: "data:image/png;base64,COLOR", x: 17, y: 29,
  width: SIZE, height: SIZE, rotation: 20, name: "밑색",
};
function raster(white = false): StudioImageDataLike {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const background = white || x < 4 || y < 4 || x >= 20 || y >= 20;
    data.set(background ? [255, 255, 255, 255] : [120, 90, 70, 255], (y * SIZE + x) * 4);
  }
  return { width: SIZE, height: SIZE, data };
}
function commitButton() {
  const button = screen.getByRole("button", { name: "명암 레이어 만들기", exact: true });
  if (!(button instanceof HTMLButtonElement)) throw new Error("명암 적용 단추가 없어요.");
  return button;
}
async function showRegion() {
  await waitFor(() => expect(document.querySelector("[data-studio-shading-region-canvas]")).not.toBeNull());
  fireEvent.click(screen.getByText("영역·배경 제외", { exact: true }));
}
beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resetStudioShadingLineArtCacheForTest();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("외부 요청은 사용하지 않아요."))));
});
afterEach(() => { takeStudioShadingAssistRequest(); cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("실제 자동 명암 패널의 영역 출력 연결", () => {
  it("배경 제외 픽셀을 실제 PNG 인코더에 넘기고 기존 권한·원본 보존·단일 커밋 경로를 사용한다", async () => {
    const source = raster();
    const before = new Uint8ClampedArray(source.data);
    const encoded: StudioImageDataLike[] = [];
    const commit = vi.fn((_next: El[]) => true);
    const setSelectedId = vi.fn();
    const model = { elements: [TARGET], groups: [], masterEditMode: false, commit, setSelectedId };
    let id = 0;
    const onCommitShading = vi.fn((request: StudioShadingCommitRequest) =>
      applyStudioShadingCommit(model, request, () => "output-" + ++id));
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={onCommitShading}
      shadingLayers={{ pageId: "page", elements: [TARGET], groups: [] }}
      decodeSource={async () => source} encodePng={image => {
        encoded.push({ ...image, data: new Uint8ClampedArray(image.data) });
        return "data:image/png;base64,OUTPUT" + encoded.length;
      }} />);
    await showRegion();
    fireEvent.click(screen.getByRole("checkbox", { name: "가장자리와 이어진 단색 배경 제외", exact: true }));
    expect(commitButton().disabled).toBe(false);
    fireEvent.click(commitButton());
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(onCommitShading).toHaveBeenCalledTimes(1);
    expect(onCommitShading.mock.calls[0]?.[0]).toMatchObject({ kind: "layers", targetId: TARGET.id, expectedSrc: TARGET.src });
    expect(encoded.length).toBeGreaterThan(0);
    let visible = 0;
    for (const image of encoded) {
      expect([image.width, image.height]).toEqual([SIZE, SIZE]);
      for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
        const alpha = image.data[(y * SIZE + x) * 4 + 3];
        if (x < 4 || y < 4 || x >= 20 || y >= 20) expect(alpha).toBe(0);
        else if (alpha) visible += 1;
      }
    }
    expect(visible).toBeGreaterThan(0);
    const committed = commit.mock.calls[0]?.[0];
    expect(committed?.find(layer => layer.id === TARGET.id)).toBe(TARGET);
    expect(setSelectedId).toHaveBeenCalledWith(TARGET.id);
    expect(source.data).toEqual(before);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("배경 제외 후 빈 영역은 적용을 비활성화하고 문서에 기록하지 않는다", async () => {
    const onCommitShading = vi.fn(() => ({ ok: true, kind: "layers" }) as const);
    render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={onCommitShading} decodeSource={async () => raster(true)} />);
    await showRegion();
    fireEvent.click(screen.getByRole("checkbox", { name: "가장자리와 이어진 단색 배경 제외", exact: true }));
    expect(commitButton().disabled).toBe(true);
    fireEvent.click(commitButton());
    expect(onCommitShading).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("다른 그림으로 바뀐 뒤 늦은 %s 결과를 적용하거나 오류로 표시하지 않는다", async settlement => {
    let resolvePending: ((value: StudioImageDataLike) => void) | undefined;
    let rejectPending: ((error: Error) => void) | undefined;
    const pending = new Promise<StudioImageDataLike>((resolve, reject) => { resolvePending = resolve; rejectPending = reject; });
    const decodeSource = vi.fn(async () => raster()).mockImplementationOnce(async () => raster())
      .mockImplementationOnce(() => pending);
    const onCommitShading = vi.fn(() => ({ ok: true, kind: "layers" }) as const);
    const { rerender } = render(<StudioShadingAssistWiredPanel selected={TARGET} onCommitShading={onCommitShading}
      decodeSource={decodeSource} encodePng={() => "data:image/png;base64,OUTPUT"} />);
    await showRegion();
    fireEvent.click(screen.getByRole("checkbox", { name: "가장자리와 이어진 단색 배경 제외", exact: true }));
    fireEvent.click(commitButton());
    await waitFor(() => expect(decodeSource).toHaveBeenCalledTimes(2));
    rerender(<StudioShadingAssistWiredPanel selected={{ ...TARGET, id: "other", src: "data:image/png;base64,OTHER" }}
      onCommitShading={onCommitShading} decodeSource={decodeSource} encodePng={() => "data:image/png;base64,OUTPUT"} />);
    if (!resolvePending || !rejectPending) throw new Error("대기 중인 디코더가 없어요.");
    const resolve = resolvePending, reject = rejectPending;
    await act(async () => {
      if (settlement === "resolve") resolve(raster()); else reject(new Error("이전 원본 읽기 실패"));
      await pending.catch(() => undefined);
    });
    expect(onCommitShading).not.toHaveBeenCalled();
    expect(screen.queryByText("이전 원본 읽기 실패")).toBeNull();
  });

  it("새 영역과 배경 조작의 접근성 이름을 영어 화면에서도 제공한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioShadingRegionControls sample={null} value={DEFAULT_STUDIO_SHADING_REGION} disabled={false}
      onChange={vi.fn()} onDrawingChange={vi.fn()} />);
    fireEvent.click(screen.getByText("Region and background exclusion", { exact: true }));
    expect(screen.getByRole("button", { name: "Whole image", exact: true })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Exclude a solid background connected to the image edge", exact: true })).toBeTruthy();
  });
});
