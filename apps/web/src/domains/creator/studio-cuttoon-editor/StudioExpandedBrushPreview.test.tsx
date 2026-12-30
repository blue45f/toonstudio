// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioExpandedBrushPreview } from "./StudioExpandedBrushPreview";

import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";

const tone = "screentone-live-mask-engine";
const mask = "vector-mask-engine";
const width = "variable-width-tool-engine";
const surgery = "vector-surgery-engine";
const samples = [
  { t: 0, leftWidthPx: 0.5, rightWidthPx: 0.25 },
  { t: 0.25, leftWidthPx: 1, rightWidthPx: 2 },
  { t: 1, leftWidthPx: 0, rightWidthPx: 1 },
];
const originalPoints = [-2, 0, 0, 0, 2, 0];
const simplifiedPoints = [-2, 0, 2, 0];

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("확장 도구의 그리기 예시 미리보기", () => {
  it.each([[tone, "스크린톤"], [mask, "벡터 마스크"]] as const)("%s의 256칸을 행 순서대로 표시한다", (loaderId, label) => {
    const bytes = Array.from({ length: 256 }, (_, index) => index);
    const alphaHex = bytes.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
    render(<StudioExpandedBrushPreview loaderId={loaderId} preview={JSON.stringify({ alphaHex })} />);
    const svg = screen.getByRole("img", { name: new RegExp(label) });
    expect(svg.getAttribute("aria-label")).toContain("16 × 16 px · 평균 불투명도 50%");
    expect(svg.getAttribute("viewBox")).toBe("0 0 16 16");
    const cells = [...svg.querySelectorAll("rect")];
    expect(cells.map((cell) => Number(cell.getAttribute("fill-opacity")))).toEqual(bytes.map((byte) => byte / 255));
    expect(cells[17]?.getAttribute("x")).toBe("1");
    expect(cells[17]?.getAttribute("y")).toBe("1");
  });

  it("완전히 투명한 마스크도 임의의 무늬를 넣지 않고 그대로 보여 준다", () => {
    render(<StudioExpandedBrushPreview loaderId={mask} preview={JSON.stringify({ alphaHex: "00".repeat(256) })} />);
    const svg = screen.getByRole("img", { name: /평균 불투명도 0%/u });
    expect(svg.querySelectorAll('rect[fill-opacity="0"]')).toHaveLength(256);
  });

  it("선의 양쪽을 같은 비율로 확대하고 표본의 위치와 폭 0을 보존한다", () => {
    render(<StudioExpandedBrushPreview loaderId={width} preview={JSON.stringify({ samples })} />);
    const svg = screen.getByRole("img", { name: /선폭 미리보기/u });
    expect(svg.getAttribute("aria-label")).toContain("왼쪽 최대 1px · 오른쪽 최대 2px");
    expect(svg.querySelector("line")?.getAttribute("x1")).toBe("64");
    expect(svg.querySelector("polygon")?.getAttribute("points")).toBe("50,8 36,36 64,120 92,120 120,36 71,8");
  });

  it("원래 선과 단순화한 선을 같은 축척으로 배치하고 실제 점 개수를 표시한다", () => {
    render(<StudioExpandedBrushPreview loaderId={surgery} preview={JSON.stringify({ originalPoints, simplifiedPoints })} />);
    const svg = screen.getByRole("img", { name: /선 단순화 미리보기/u });
    expect(svg.getAttribute("aria-label")).toContain("원본 점 3개(위) · 단순화 후 2개(아래)");
    expect([...svg.querySelectorAll("polyline")].map((line) => line.getAttribute("points"))).toEqual([
      "8,30 120,30 232,30",
      "8,90 232,90",
    ]);
    expect(svg.querySelectorAll("circle")).toHaveLength(5);
  });

  it("수직선의 좌표는 가로 폭이 없어도 그릴 수 있다", () => {
    const preview = JSON.stringify({ originalPoints: [8, 1, 8, 3, 8, 5], simplifiedPoints: [8, 1, 8, 5] });
    render(<StudioExpandedBrushPreview loaderId={surgery} preview={preview} />);
    expect(screen.getByRole("img").querySelector("polyline")?.getAttribute("points")).toBe("120,8 120,30 120,52");
  });

  it("영어 화면에서 그림의 읽기 이름과 수치도 영어로 안내한다", () => {
    showStudioIn("en");
    const { container } = render(<>
      <StudioExpandedBrushPreview loaderId={tone} preview={JSON.stringify({ alphaHex: "ff".repeat(256) })} />
      <StudioExpandedBrushPreview loaderId={mask} preview={JSON.stringify({ alphaHex: "80".repeat(256) })} />
      <StudioExpandedBrushPreview loaderId={width} preview={JSON.stringify({ samples })} />
      <StudioExpandedBrushPreview loaderId={surgery} preview={JSON.stringify({ originalPoints, simplifiedPoints })} />
    </>);
    expect(screen.getAllByRole("img", { name: /preview/i })).toHaveLength(4);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  const invalid: [StudioEcosystemLoaderId, string][] = [
    [tone, ""], [tone, "null"], [tone, "not JSON"], [tone, '{"alphaHex":'], [tone, "[]"],
    [tone, JSON.stringify({ alphaHex: "ff".repeat(255) })],
    [mask, JSON.stringify({ alphaHex: "ff".repeat(257) })],
    [mask, JSON.stringify({ alphaHex: "fg".repeat(256) })],
    [mask, JSON.stringify({ alphaHex: "00".repeat(256) }) + " ".repeat(900)],
    [width, JSON.stringify({ samples: [] })],
    [width, JSON.stringify({ samples: samples.slice(0, 1) })],
    [width, JSON.stringify({ samples: [...samples].reverse() })],
    [width, JSON.stringify({ samples: [samples[0], samples[0]] })],
    [width, JSON.stringify({ samples: [null, samples[1]] })],
    [width, JSON.stringify({ samples: [{ t: -0.2, leftWidthPx: 1, rightWidthPx: 1 }, samples[1]] })],
    [width, JSON.stringify({ samples: [samples[0], { t: 1.2, leftWidthPx: 1, rightWidthPx: 1 }] })],
    [width, JSON.stringify({ samples: [samples[0], { t: 1, leftWidthPx: 8000, rightWidthPx: 8000 }] })],
    [width, JSON.stringify({ samples: [samples[0], { t: 1, leftWidthPx: -1, rightWidthPx: 2 }] })],
    [width, JSON.stringify({ samples: [samples[0], { t: 1, leftWidthPx: "1", rightWidthPx: 2 }] })],
    [width, JSON.stringify({ samples: samples.map(({ t }) => ({ t, leftWidthPx: 0, rightWidthPx: 0 })) })],
    [width, JSON.stringify({ samples }).replace("0.5", "1e999")],
    [surgery, JSON.stringify({ originalPoints, simplifiedPoints: [0, 0, 1] })],
    [surgery, JSON.stringify({ originalPoints: [0, 1], simplifiedPoints })],
    [surgery, JSON.stringify({ originalPoints, simplifiedPoints: [0, 0, null, 1] })],
    [surgery, JSON.stringify({ originalPoints, simplifiedPoints: [0, 0, 0, 0] })],
    [surgery, JSON.stringify({ originalPoints, simplifiedPoints: [0, 0, 1e100, 1] })],
    ["underpainting-panel", JSON.stringify({ samples })],
    [tone, JSON.stringify({ samples })],
  ];

  it.each(invalid)("잘못된 입력은 그림으로 만들지 않는다 (%s, %#)", (loaderId, preview) => {
    const { container } = render(<StudioExpandedBrushPreview loaderId={loaderId} preview={preview} />);
    expect(container.firstChild).toBeNull();
  });
});
