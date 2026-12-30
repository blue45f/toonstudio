// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioExpandedSamplePicture } from "./StudioExpandedSamplePicture";
import { isDeferredEcosystemModule, loadEcosystemModule, type StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import { executeLiveEngineSample } from "./studio-expanded-tool-engine-runner";

const layout = "auto-layout-grid-engine";
const mask = "colorize-mask-engine";

async function renderSample(loaderId: StudioEcosystemLoaderId) {
  const engine = await loadEcosystemModule(loaderId);
  if (isDeferredEcosystemModule(engine)) throw new Error(loaderId);
  const report = executeLiveEngineSample(loaderId, engine);
  expect(report.status).toBe("ok");
  render(<StudioExpandedSamplePicture loaderId={loaderId} preview={report.jsonPreview} />);
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("전문 도구 예시 그림", () => {
  it("실제 배치 결과의 크기, 여백과 두 항목의 간격을 그대로 보여 준다", async () => {
    await renderSample(layout);
    const picture = screen.getByRole("img", { name: /배치 예시.*320 × 120 px.*12 px/u });
    expect(picture.getAttribute("viewBox")).toBe("0 0 320 120");
    expect(picture.getAttribute("width")).toBe("100%");
    const rects = [...picture.querySelectorAll("rect")];
    expect(rects.map(rect => ["x", "y", "width", "height"].map(key => rect.getAttribute(key)))).toEqual([
      ["0", "0", "320", "120"],
      ["8", "8", "80", "60"],
      ["100", "8", "80", "60"],
    ]);
  });

  it("실제 채색 힌트의 좌표와 색, 반지름의 두 배인 선 굵기를 사용한다", async () => {
    useI18n.setState({ lang: "en" });
    await renderSample(mask);
    const picture = screen.getByRole("img", { name: /Color hint.*#e06c4b.*8 px/iu });
    const line = picture.querySelector("polyline");
    expect(line?.getAttribute("points")).toBe("12,16 48,36");
    expect(line?.getAttribute("stroke")).toBe("#e06c4b");
    expect(line?.getAttribute("stroke-width")).toBe("8");
    expect(line?.getAttribute("stroke-linecap")).toBe("round");
  });

  it("점 하나도 주어진 크기와 색으로 그리고, 빈 결과로 바뀌면 지운다", () => {
    const preview = JSON.stringify({ colorHex: "#16Aa9E", points: [{ x: 2, y: 3 }], radiusPx: 7 });
    const { rerender, container } = render(<StudioExpandedSamplePicture loaderId={mask} preview={preview} />);
    const dot = screen.getByRole("img").querySelector("circle");
    expect(["cx", "cy", "r", "fill"].map(key => dot?.getAttribute(key))).toEqual(["2", "3", "7", "#16Aa9E"]);
    rerender(<StudioExpandedSamplePicture loaderId={mask} preview="" />);
    expect(container.firstChild).toBeNull();
  });

  const containerRect = { x: 10, y: 20, width: 50, height: 50 };
  const stroke = { colorHex: "#123456", points: [{ x: 2, y: 3 }], radiusPx: 4 };
  it.each([
    [layout, " "],
    [layout, '{"children":[\n… (출력 생략)'],
    [layout, JSON.stringify({ containerRect, children: [] })],
    [layout, JSON.stringify({ containerRect, children: [containerRect, { ...containerRect, x: 11 }] })],
    [layout, JSON.stringify({ containerRect, children: [{ ...containerRect, width: 0 }] })],
    [mask, JSON.stringify({ ...stroke, points: [] })],
    [mask, JSON.stringify({ ...stroke, points: [{ x: 1e12, y: 0 }] })],
    [mask, JSON.stringify({ ...stroke, points: [{ x: "2", y: 0 }] })],
    [mask, JSON.stringify({ ...stroke, colorHex: "url(https://example.invalid/color)" })],
    [mask, JSON.stringify({ ...stroke, transparent: true })],
    [mask, JSON.stringify({ ...stroke, radiusPx: 0 })],
    [mask, JSON.stringify({ ...stroke, radiusPx: 49 })],
    ["lt-vector-brush-engine", JSON.stringify(stroke)],
  ] as const)("불완전하거나 지원하지 않는 결과는 숨긴다 · %s %#", (loaderId, preview) => {
    const { container } = render(<StudioExpandedSamplePicture loaderId={loaderId} preview={preview} />);
    expect(container.firstChild).toBeNull();
  });
});
