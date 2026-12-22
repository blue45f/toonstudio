// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetStudioRebelleEnvironmentForTests, setStudioRebelleEnvironment } from "./studio-rebelle-physics-store";
import { resetStudioWetWashLivePipelineCacheForTests } from "./studio-wet-wash-live-pipeline";
import { StudioDrawNode } from "./StudioDrawNode";
import * as wetPaperHost from "./wet-paper/studio-wet-paper-host";

import type { DrawEl } from "../studio-element-model";
import type { ReactNode } from "react";

vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { Fragment, createElement } = await import("react");
  const shape = () => null;
  return {
    Arrow: shape, Circle: shape, Ellipse: shape, Line: shape, Path: shape, Rect: shape, Shape: shape, Star: shape,
    Group: ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children),
  };
});

/** 젖은 종이로 굽는 브러시 네 가지. */
const WET_PAPER_BRUSHES = ["watercolor--curtis-bake", "watercolor--granulating-bake", "ink-wash--moxi-bake", "ink-wash--dry-brush"];
const RECORDED = { tiltXDeg: 30, tiltYDeg: -15, gravityStrength: 0.5, dryingMode: "dry" } as const;

const wetStroke = (brush: string, overrides: Partial<DrawEl> = {}): DrawEl => ({
  id: `wet-environment-${brush}`,
  type: "draw",
  kind: "freehand",
  mode: "pen",
  brush,
  brushCatalogId: brush,
  watercolorPipeline: "causal-walker-v2",
  points: [40, 50, 540, 54],
  pressures: [0.5, 0.5],
  stroke: "#7653bf",
  strokeWidth: 24,
  ...overrides,
});

/** 획을 문서로 그렸을 때 마지막 굽기 요청에 실린 종이 환경. 요청이 없으면 실패한다. */
function requestedEnvironment(element: DrawEl) {
  const request = vi.spyOn(wetPaperHost, "requestStudioWetPaperBake");
  render(<StudioDrawNode el={element} />);
  expect(request, element.brush).toHaveBeenCalled();
  return request.mock.calls.at(-1)?.[1].wetPaperEnvironment;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  wetPaperHost.resetStudioWetPaperBakeHostForTests();
  resetStudioWetWashLivePipelineCacheForTests();
  resetStudioRebelleEnvironmentForTests();
});

describe("StudioDrawNode 젖은 종이 환경", () => {
  it.each(WET_PAPER_BRUSHES)("%s 획은 지금 패널 설정이 아니라 획에 기록된 종이 환경으로 굽는다", (brush) => {
    setStudioRebelleEnvironment({ tiltXDeg: -45, dryingMode: "rewet" });
    expect(requestedEnvironment(wetStroke(brush, { wetPaperEnvironment: RECORDED }))).toEqual(RECORDED);
  });

  it.each(WET_PAPER_BRUSHES)("%s 획에 기록이 없으면 패널 설정과 상관없이 기본 종이로 굽는다", (brush) => {
    setStudioRebelleEnvironment({ tiltXDeg: -45, dryingMode: "rewet" });
    expect(requestedEnvironment(wetStroke(brush))).toBeUndefined();
  });
});
