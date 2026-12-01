// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildStudioShadingAssistDraft } from "../studio-shading-assist";

import { buildStudioShadingGeometry } from "./studio-shading-depth-geometry";
import { composeStudioShadingBake } from "./studio-shading-layer-commit-plan";
import { StudioShadingPreview } from "./StudioShadingPreview";

import type { StudioImageDataLike } from "../studio-filters";

import { useI18n } from "@/shared/lib/i18n";

function disc(size: number): StudioImageDataLike {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (Math.hypot(x - size / 2, y - size / 2) < size * 0.4) data.set([210, 180, 150, 255], (y * size + x) * 4);
    }
  }
  return { data, width: size, height: size };
}

let painted: Uint8ClampedArray[] = [];

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  painted = [];
  // jsdom에는 캔버스가 없어 putImageData에 넘긴 픽셀만 기록한다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: (image: { data: Uint8ClampedArray }) => {
      painted.push(new Uint8ClampedArray(image.data));
    },
  }) as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("자동 명암 미리보기", () => {
  const sample = disc(20);
  const draft = buildStudioShadingAssistDraft(sample, { shadingModel: "spherical-volume", rimLightStrength: 60, lightLayer: true, blendMode: "multiply" });
  if (draft.status !== "created") throw new Error("초안 없음");

  it("레이어와 같은 식(곱하기 → 스크린)으로 그리고 요약 문장을 둔다", () => {
    render(<StudioShadingPreview sample={sample} draft={draft} blendMode="multiply" includeLight geometry={null} summary="빛 방위 315°·고도 45°, 그림자 비율 42%" />);
    expect(screen.getByRole("img", { name: "자동 명암 미리보기" })).toBeTruthy();
    expect(screen.getByText("빛 방위 315°·고도 45°, 그림자 비율 42%")).toBeTruthy();
    const expected = composeStudioShadingBake(sample, draft.mask, draft.light ?? null, "multiply");
    expect(Array.from(painted.at(-1) ?? [])).toEqual(Array.from(expected.data));
  });

  it("누르고 있는 동안은 원본, 떼면 다시 명암이다", () => {
    render(<StudioShadingPreview sample={sample} draft={draft} blendMode="multiply" includeLight={false} geometry={null} summary="요약" />);
    const hold = screen.getByRole("button", { name: "누르고 있으면 원본" });
    fireEvent.pointerDown(hold);
    expect(Array.from(painted.at(-1) ?? [])).toEqual(Array.from(sample.data));
    fireEvent.pointerUp(hold);
    const shadowOnly = composeStudioShadingBake(sample, draft.mask, null, "multiply");
    expect(Array.from(painted.at(-1) ?? [])).toEqual(Array.from(shadowOnly.data));
  });

  it("깊이 보기는 형태 필드가 있을 때만 켤 수 있고 켜면 높이를 그린다", () => {
    const { rerender } = render(<StudioShadingPreview sample={sample} draft={draft} blendMode="multiply" includeLight geometry={null} summary="요약" />);
    const toggle = screen.getByRole("button", { name: "깊이 보기" });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    const geometry = buildStudioShadingGeometry(sample, null, {});
    rerender(<StudioShadingPreview sample={sample} draft={draft} blendMode="multiply" includeLight geometry={geometry} summary="요약" />);
    fireEvent.click(screen.getByRole("button", { name: "깊이 보기" }));
    expect(screen.getByRole("button", { name: "깊이 보기" }).getAttribute("aria-pressed")).toBe("true");
    const center = (10 * 20 + 10) * 4;
    expect(painted.at(-1)?.[center + 3]).toBe(255);
    expect(painted.at(-1)?.[3]).toBe(0);
  });

  it("AI 입체에서 형태를 아직 읽지 않았으면 안내를 보인다", () => {
    render(<StudioShadingPreview sample={sample} draft={null} blendMode="multiply" includeLight geometry={null} summary="요약" waiting />);
    expect(screen.getByText("형태를 읽으면 미리보기에 명암이 보여요.")).toBeTruthy();
    expect(Array.from(painted.at(-1) ?? [])).toEqual(Array.from(sample.data));
  });
});
