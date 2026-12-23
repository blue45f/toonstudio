/** 컷에 담긴 레이어만 골라 옮길 때: 컷은 원본에 없어도 속을 자르고, 숨긴 컷은 속까지 숨기며, 끊긴 연결은 예외가 아니라 사유가 된다. */
import { describe, expect, it } from "vitest";

import {
  prepareStudioVectorReferenceExport,
  renderPreparedStudioVectorReference,
  renderStudioVectorReference,
  type StudioVectorReferenceRenderOptions,
} from "../drawing/vector-fill-reference";

import {
  isStudioEditableRasterCopyPlanCurrent,
  planStudioEditableRasterCopy,
  prepareAndRenderStudioEditableRasterCopy,
  renderStudioEditableRasterCopy,
  summarizeStudioRasterPreparationSources,
  type StudioEditableRasterCopyInput,
} from "./studio-raster-edit-preparation";

import type { El } from "../studio-element-model";

type Panel = Extract<El, { type: "frame" }>;
type Stroke = Extract<El, { type: "draw" }>;

const panel = (patch: Partial<Panel> = {}): Panel => ({
  id: "panel", type: "frame", x: 20, y: 30, width: 100, height: 80, bgColor: "#abcdef", stroke: "#123456", strokeWidth: 3, ...patch,
});
/** 컷 틀 폴더를 가져오면 이렇게 배경도 테두리도 없는 컷이 된다. */
const clearPanel = (patch: Partial<Panel> = {}): Panel => panel({ bgColor: "transparent", stroke: "transparent", strokeWidth: 0, ...patch });
const stroke = (id: string, patch: Partial<Stroke> = {}): Stroke => ({
  id, type: "draw", kind: "freehand", points: [30, 60, 110, 60], stroke: "#111111", strokeWidth: 4, brush: "marker", ...patch,
});
const inside = (id = "inside", patch: Partial<Stroke> = {}): Stroke => stroke(id, { frameClipId: "panel", ...patch });
const copy = (elements: readonly El[], patch: Partial<StudioEditableRasterCopyInput> = {}): StudioEditableRasterCopyInput => ({
  pageId: "page-1", width: 200, height: 200, elements, includeBackground: false, ...patch,
});
const census = (elements: readonly El[]) => summarizeStudioRasterPreparationSources({ width: 200, height: 200, elements });

const PANEL_PATH = '<rect x="20" y="30" width="100" height="80"/>';
/** SVG에서 컷에 맞춰 잘린 그림의 수. 컷 자신의 배경은 세지 않는다. */
const clippedCount = (svg: string): number => (svg.match(/<clipPath id="se?c\d+"[^>]*><rect x="20" y="30" width="100" height="80"\/><\/clipPath>/gu) ?? []).length;
const capture = (svgs: string[]): StudioVectorReferenceRenderOptions => ({
  workerFactory: null,
  rasterExecutionBackend: "custom",
  rasterize: async ({ svg, width, height }) => { svgs.push(svg); return { dataUrl: "data:image/png;base64,iVBORw0KGgo=", width, height }; },
});

describe("컷에 담긴 레이어의 집계", () => {
  it("배경도 테두리도 없는 컷에 담긴 레이어를 그대로 옮길 수 있다고 센다", () => {
    const summary = census([clearPanel(), inside()]);
    expect(summary.exactRenderableSourceIds).toEqual(["inside"]);
    expect(summary.unsupportedVisibleCount).toBe(0);
  });

  it.each([
    { state: "없는", page: [inside("cut"), stroke("free")] },
    { state: "둘인", page: [clearPanel(), clearPanel(), inside("cut"), stroke("free")] },
  ])("$state 컷에 연결된 레이어는 까닭을 달아 빼고 나머지는 센다", ({ page }) => {
    const summary = census(page);
    expect(summary.exactRenderableSourceIds).toEqual(["free"]);
    expect(summary.unsupportedVisibleCount).toBe(1);
    expect(summary.unsupportedReasons).toEqual(["연결된 컷을 찾을 수 없는 레이어는 그대로 옮길 수 없어요."]);
  });

  it("숨긴 컷에 연결된 레이어는 화면처럼 함께 숨은 것으로 세고, 컷이 숨긴 그룹에 들었으면 그대로 센다", () => {
    const hidden = census([panel({ hidden: true }), inside("cut"), stroke("free")]);
    expect(hidden).toMatchObject({ exactRenderableSourceIds: ["free"], unsupportedVisibleCount: 0, visibleContentCount: 1, hiddenContentCount: 2 });
    const grouped = summarizeStudioRasterPreparationSources({
      width: 200, height: 200, elements: [panel({ groupId: "folder" }), inside("cut")], groups: [{ id: "folder", name: "폴더", hidden: true }],
    });
    expect(grouped).toMatchObject({ exactRenderableSourceIds: ["cut"], unsupportedVisibleCount: 0, hiddenContentCount: 1 });
  });

  it("컷에 자르지 않는 레이어와 컷 자신은 연결을 따지지 않는다", () => {
    const summary = census([panel({ frameClipId: "gone" }), stroke("loose", { frameClipId: "gone", noClip: true })]);
    expect(summary.exactRenderableSourceIds).toEqual(["panel", "loose"]);
  });

  it("다른 까닭이 먼저 있어도 끊긴 연결 때문에 멈추지 않는다", () => {
    const summary = census([inside("cut", { groupId: "gone" })]);
    expect(summary.unsupportedReasons).toEqual(["연결되지 않은 레이어 그룹은 안전하게 합성할 수 없어요."]);
  });
});

describe("컷에 담긴 레이어의 복사와 병합", () => {
  it.each([
    { how: "컷에 연결된", source: inside() },
    { how: "컷 안에 놓인", source: stroke("inside") },
  ])("컷을 함께 고르지 않아도 $how 레이어를 컷에 맞춰 자르고 컷은 그리지 않는다", async ({ source }) => {
    const input = copy([panel(), source], { sourceIds: ["inside"] });
    const planned = planStudioEditableRasterCopy(input);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const svgs: string[] = [];
    await renderStudioEditableRasterCopy(planned.plan, renderStudioVectorReference, capture(svgs));
    const fused = await prepareAndRenderStudioEditableRasterCopy(input, prepareStudioVectorReferenceExport, renderPreparedStudioVectorReference, capture(svgs));
    expect(fused.ok).toBe(true);
    expect(svgs).toHaveLength(2);
    for (const svg of svgs) {
      expect(clippedCount(svg)).toBe(1);
      expect(svg).toContain(PANEL_PATH);
      expect(svg).not.toContain("#abcdef");
      expect(svg).not.toContain("#123456");
    }
  });

  it("컷에 자르지 않는 레이어는 컷 안에 있어도 자르지 않는다", async () => {
    const planned = planStudioEditableRasterCopy(copy([panel(), stroke("loose", { noClip: true })], { sourceIds: ["loose"] }));
    if (!planned.ok) throw new Error(planned.code);
    const svgs: string[] = [];
    await renderStudioEditableRasterCopy(planned.plan, renderStudioVectorReference, capture(svgs));
    expect(svgs.map(clippedCount)).toEqual([0]);
  });

  it("숨긴 컷에 연결된 레이어는 보이지 않으므로 복사할 원본이 아니다", () => {
    const page = [panel({ hidden: true }), inside("cut"), stroke("free")];
    expect(planStudioEditableRasterCopy(copy(page))).toMatchObject({ ok: true, plan: { sourceIds: ["free"] } });
    expect(planStudioEditableRasterCopy(copy(page, { sourceIds: ["cut"] }))).toMatchObject({ ok: false, code: "source-selection-mismatch" });
  });

  it("연결된 컷이 없으면 예외 대신 레이어 이름과 조치를 알린다", () => {
    expect(planStudioEditableRasterCopy(copy([inside("cut", { name: "선화" })]))).toEqual({
      ok: false,
      code: "unsupported-fidelity",
      reason: { code: "unsupportedFidelity.filter", params: { layers: "‘선화’", moreCount: "", actions: "structure" } },
    });
  });

  it("속을 자르는 컷이 움직이면 낡은 계획이고, 색이나 다른 컷이 바뀌면 아니다", () => {
    const other = panel({ id: "other", x: 140, width: 40 });
    const input = copy([clearPanel(), other, inside()], { sourceIds: ["inside"] });
    const planned = planStudioEditableRasterCopy(input);
    if (!planned.ok) throw new Error(planned.code);
    const isCurrent = (elements: readonly El[]) => isStudioEditableRasterCopyPlanCurrent(planned.plan, { ...input, elements });
    expect(isCurrent([clearPanel(), other, inside()])).toBe(true);
    expect(isCurrent([clearPanel({ x: 21 }), other, inside()])).toBe(false);
    expect(isCurrent([clearPanel({ points: [0, 0, 100, 0, 100, 80] }), other, inside()])).toBe(false);
    expect(isCurrent([other, inside()])).toBe(false);
    expect(isCurrent([panel(), { ...other, x: 150 }, inside()])).toBe(true);
    const loose = copy([clearPanel(), stroke("loose", { noClip: true })], { sourceIds: ["loose"] });
    const free = planStudioEditableRasterCopy(loose);
    if (!free.ok) throw new Error(free.code);
    expect(isStudioEditableRasterCopyPlanCurrent(free.plan, { ...loose, elements: [clearPanel({ x: 21 }), stroke("loose", { noClip: true })] })).toBe(true);
  });
});
