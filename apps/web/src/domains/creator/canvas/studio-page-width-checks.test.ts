import { describe, expect, it } from "vitest";

import { createStudioCharmContextReader, type StudioCharmHostSession } from "../charm/studio-charm-host-bridge";
import { createStudioCutBackplateStagePort } from "../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import { inspectStudioFinishQuality } from "../studio-finish-quality";
import { inspectStudioQuality } from "../studio-quality-inspection";
import { buildShortformInputFromHistory } from "../timelapse-shortform/timelapse-history-stage-adapter";

import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

/** 기본 너비(720)가 아닌 페이지에서 검사와 도구가 그 페이지의 너비를 쓰는지 본다. */
const WIDTH = 1200;
const image = (id: string, x: number): El => ({ id, type: "image", src: "data:image/png;base64,AA==", x, y: 200, width: 100, height: 100, rotation: 0 });
const page = (elements: El[], canvasW?: number): PageState => ({ id: "page", elements, bg: "#ffffff", bgGrad: null, canvasH: 1600, ...(canvasW ? { canvasW } : {}) });

describe("폭이 다른 페이지의 마감 검사", () => {
  const outside = (source: PageState) => ({
    finish: inspectStudioFinishQuality({ pages: [source] }).issues.map(({ code }) => code).filter((code) => code.includes("OUTSIDE")),
    quality: inspectStudioQuality({ pages: [source] }).issues.map(({ code }) => code).filter((code) => code === "ELEMENT_OUTSIDE_PAGE" || code === "ELEMENT_CLIPPED"),
  });

  it("페이지 안에 있으면 720px 오른쪽이어도 «페이지 밖»이라고 하지 않는다", () => {
    expect(outside(page([image("a", 1000)], WIDTH))).toEqual({ finish: [], quality: [] });
    expect(outside(page([image("a", WIDTH - 50)], WIDTH))).toEqual({ finish: ["ELEMENT_PARTLY_OUTSIDE_PAGE"], quality: ["ELEMENT_CLIPPED"] });
    expect(outside(page([image("a", 1000)]))).toEqual({ finish: ["ELEMENT_OUTSIDE_PAGE"], quality: ["ELEMENT_OUTSIDE_PAGE"] });
  });

  it("좁은 페이지에서 밖으로 나간 것은 알려 준다", () => {
    expect(outside(page([image("a", 650)], 600)).finish).toEqual(["ELEMENT_OUTSIDE_PAGE"]);
  });
});

describe("폭이 다른 페이지의 도구", () => {
  it("참 바와 컷 배경 읽기, 타임랩스가 페이지의 너비를 쓴다", () => {
    const activePage = page([], WIDTH);
    const session = { activePage, canvasH: 1600, canvasFlipH: false, canvasRotation: 0, snapEnabled: false, gridSize: 40, effScale: 1 } as unknown as StudioCharmHostSession;
    expect(createStudioCharmContextReader().read(session, 0).documentWidth).toBe(WIDTH);
    expect(createStudioCutBackplateStagePort(() => ({ activePage, stageRef: { current: null }, canvasH: 1600, effScale: 1, elementById: new Map() })).geometry().documentWidth).toBe(WIDTH);
    const planned = buildShortformInputFromHistory({ history: [[activePage]], steps: [{ historyIndex: 0, label: "스케치", elementCount: 1 }], pageId: "page" } as never);
    expect(new Set(planned.stageSnapshots.map(({ width }) => width))).toEqual(new Set([WIDTH]));
  });
});
