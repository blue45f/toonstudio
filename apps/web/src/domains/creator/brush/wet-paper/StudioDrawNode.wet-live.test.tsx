// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as material from "../studio-brush-alias-profile";
import * as carrier from "../studio-wet-ribbon-carrier";
import * as surface from "./studio-watercolor-settled-surface";

import { STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION } from "../studio-brush-engine-program-set";
import { resetStudioWetWashLivePipelineCacheForTests } from "../studio-wet-wash-live-pipeline";
import { StudioDrawNode } from "../StudioDrawNode";

import { prewarmStudioWetLive } from "./studio-wet-live";
import { studioWetLiveHostStats } from "./studio-wet-live-host";
import { createWetLiveTestCanvas } from "./studio-wet-live-stroke.test-support";
import { resetStudioWetPaperBakeHostForTests, studioWetPaperBakeHostStatsForTests } from "./studio-wet-paper-host";

import type { DrawEl } from "../../studio-element-model";
import type { ReactNode } from "react";

interface PaintContext { globalAlpha: number; drawImage: (...args: unknown[]) => void }

const { layer, painters } = vi.hoisted(() => ({
  layer: { batchDraw: vi.fn(), drawScene: vi.fn() },
  painters: [] as ((context: unknown) => void)[],
}));

// 화면 노드만 대체하고 실제 플래너·파이프라인·리졸버·라이브 진행기를 통과시킨다. 그룹은 레이어 하나 위에 있는 것처럼 군다.
vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { createElement, Fragment, forwardRef, useImperativeHandle } = await import("react");
  const shape = () => null;
  const Shape = ({ sceneFunc }: { sceneFunc?: (context: unknown) => void }) => {
    if (sceneFunc) painters.push(sceneFunc);
    return null;
  };
  const Group = forwardRef<unknown, { children?: ReactNode }>(function Group({ children }, ref) {
    useImperativeHandle(ref, () => ({ getParent: () => null, getLayer: () => layer }));
    return createElement(Fragment, null, children);
  });
  return { Arrow: shape, Circle: shape, Ellipse: shape, Line: shape, Path: shape, Rect: shape, Shape, Star: shape, Group };
});

const BRUSHES = ["ink-wash--moxi-bake", "watercolor--curtis-bake", "watercolor--granulating-bake", "ink-wash--dry-brush"];

function wetEl(brush: string, overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "causal-wet-live", type: "draw", kind: "freehand", mode: "pen", brush, brushCatalogId: brush,
    watercolorPipeline: "causal-walker-v2", points: [40, 50, 240, 54], pressures: [0.5, 0.5],
    stroke: "#7653bf", strokeWidth: 24, ...overrides,
  };
}

/** 마지막으로 렌더한 획이 화면에 옮기는 그림. 기본 워시를 그렸으면 undefined 다. */
function paintedPicture(): unknown {
  const drawImage = vi.fn();
  const context = new Proxy<PaintContext>({ globalAlpha: 1, drawImage }, {
    get: (target, name) => (name in target ? Reflect.get(target, name) : () => undefined),
  });
  painters.at(-1)?.(context);
  return drawImage.mock.calls[0]?.[0];
}

beforeEach(async () => {
  const createElement = document.createElement.bind(document);
  Object.defineProperty(document, "createElement", {
    configurable: true,
    value: (tag: string, options?: ElementCreationOptions) => (tag === "canvas" ? createWetLiveTestCanvas() : createElement(tag, options)),
  });
  await prewarmStudioWetLive();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "createElement");
  layer.batchDraw.mockClear();
  layer.drawScene.mockClear();
  painters.length = 0;
  resetStudioWetPaperBakeHostForTests();
  resetStudioWetWashLivePipelineCacheForTests();
});

describe("젖은 종이 획의 렌더 배선", () => {
  it.each(BRUSHES)("%s 초안은 정착 굽기 없이 라이브 그림을 그리고, 증분 계획을 다시 세우지 않는다", (brush) => {
    const materialSpy = vi.spyOn(material, "applyStudioBrushAliasWatercolorMaterial");
    const carrierSpy = vi.spyOn(carrier, "planStudioWetRibbonCarrier");
    render(<StudioDrawNode activeDraft el={wetEl(brush)} />);
    expect(paintedPicture()).toBeDefined();
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 1, settling: 0 });
    expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(0);
    expect(materialSpy).not.toHaveBeenCalled();
    expect(carrierSpy).not.toHaveBeenCalled();
  });

  it("번지는 동안에는 획을 다시 렌더하지 않고 레이어만 다시 그린다", async () => {
    const resolveSpy = vi.spyOn(surface, "resolveStudioWatercolorSettledSurface");
    render(<StudioDrawNode activeDraft el={wetEl("ink-wash--moxi-bake")} />);
    await vi.waitFor(() => expect(layer.drawScene.mock.calls.length).toBeGreaterThan(3), 4_000);
    expect(resolveSpy).toHaveBeenCalledTimes(1);
  });

  it("커밋된 획은 초안의 그림을 이어받으면서 최종 굽기를 요청한다", () => {
    const el = wetEl("ink-wash--moxi-bake");
    const draft = render(<StudioDrawNode activeDraft el={el} />);
    const live = paintedPicture();
    const carrierSpy = vi.spyOn(carrier, "planStudioWetRibbonCarrier");
    render(<StudioDrawNode el={el} />);
    draft.unmount();
    expect(paintedPicture()).toBe(live);
    expect(live).toBeDefined();
    expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(1);
    // 그림이 있으면 쓰지 않을 기본 워시를 계획하지 않는다.
    expect(carrierSpy).not.toHaveBeenCalled();
  });

  it("그린 적 없는 획의 커밋 렌더는 최종 굽기만 요청하고 그동안 기본 워시를 그린다", () => {
    const carrierSpy = vi.spyOn(carrier, "planStudioWetRibbonCarrier");
    const resolveSpy = vi.spyOn(surface, "resolveStudioWatercolorSettledSurface");
    render(<StudioDrawNode el={wetEl("ink-wash--dry-brush")} />);
    expect(resolveSpy.mock.results.at(-1)?.value).toMatchObject({ wetPaperBake: null });
    expect(carrierSpy).toHaveBeenCalledTimes(1);
    expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(1);
    expect(studioWetLiveHostStats().sessions).toBe(0);
  });

  it.each([{ wetEdgeBloomProgramId: "edge-bloom" }, { livingInkBakeProgramId: "sumi-flow-bake" }])(
    "커스텀 프로그램 %j가 젖은 종이 레인 핀보다 우선한다", (watercolor) => {
      render(<StudioDrawNode activeDraft el={wetEl("ink-wash--dry-brush", {
        brushEnginePrograms: { version: STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION, watercolor },
      })} />);
      expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(0);
      expect(studioWetLiveHostStats().sessions).toBe(0);
    },
  );

  it("그리던 획에 커스텀 프로그램을 얹으면 라이브 그림을 내려놓고 작업을 버린다", async () => {
    const mounted = render(<StudioDrawNode activeDraft el={wetEl("ink-wash--dry-brush")} />);
    expect(studioWetLiveHostStats().sessions).toBe(1);
    mounted.rerender(<StudioDrawNode activeDraft el={wetEl("ink-wash--dry-brush", {
      brushEnginePrograms: { version: STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION, watercolor: { wetEdgeBloomProgramId: "edge-bloom" } },
    })} />);
    expect(paintedPicture()).toBeUndefined();
    await vi.waitFor(() => expect(studioWetLiveHostStats().sessions).toBe(0), 3_000);
  });

  it.each([true, false])("StrictMode active=%s 재설정 뒤에도 작업이 이어지고 실제 언마운트는 놓아준다", async (activeDraft) => {
    const mounted = render(<StrictMode><StudioDrawNode activeDraft={activeDraft} el={wetEl("ink-wash--dry-brush")} /></StrictMode>);
    await Promise.resolve();
    expect(studioWetLiveHostStats().sessions).toBe(activeDraft ? 1 : 0);
    if (activeDraft) {
      // 붙어 있는 동안에는 이어받기를 기다리는 시간이 지나도 버리지 않는다.
      await new Promise((resolve) => setTimeout(resolve, 1_300));
      expect(studioWetLiveHostStats().sessions).toBe(1);
    } else {
      expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(1);
      await vi.waitFor(() => expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 1, pendingSolves: 0 }), 5_000);
    }
    mounted.unmount();
    await vi.waitFor(() => expect(studioWetLiveHostStats().sessions).toBe(0), 3_000);
    expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(0);
  });
});
