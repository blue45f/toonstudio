import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { studioLiveAdjustmentDescriptorError } from "../contracts/studio-work-asset-contract";
import type { StudioCrdtJsonValue } from "./studio-crdt-scene-schema";
import { STUDIO_ADJUSTMENT_ENGINE_IDS, studioAdjustmentDefaultParams } from "../filter/adjustment-stack";
import { describe, expect, it } from "vitest";
import { StudioLiveAdjustmentMetadataSchema } from "../contracts/studio-live-adjustment-contract";
import { validateStudioCrdtSceneElementPayload } from "./studio-crdt-scene-schema";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { createStudioWorkAssetInitialImageDescriptor } from "../project/work-asset-admission";
import { buildStudioLiveAdjustmentRenderTree, createStudioLiveAdjustment, studioLiveAdjustmentRenderRevision } from "./live-adjustment";
import { createStudioLiveAdjustmentPlan, createStudioAdjustmentLayerRuntimeRecipe, executeStudioAdjustmentLayerRuntime, executeStudioAdjustmentLayerRuntimeSync } from "../studio-adjustment-layer-runtime";
import { studioDocumentAllowsKonvaHide } from "../render/studio-document-scene-lower";
import { blendAdjustmentRgb, resolveAdjustmentCompositeBlendMode } from "../layer/studio-adjustment-composite-executor";
import type { El } from "../studio-element-model";

const image = (id: string): El => ({ ...createStudioLiveAdjustment(id, 800, 1080), adjustmentLayer: undefined });
const invert = () => ({ ...createStudioLiveAdjustment("adjust", 800, 1080), smartFilters: { version: 1 as const, entries: [{ id: "invert", engine: "invert" as const, enabled: true, params: {} }] } });
const project = (elements: unknown[]) => ({ version: 2, title: "live adjustment", description: "", tagsText: "", pagesList: [{ id: "page", elements, bg: "#ffffff", bgGrad: null, canvasH: 1080 }], currentPageId: "page", webtoonTheme: "classic", panelGutter: 24 });

describe("live adjustment document consumers", () => {
  it("folds the real painter order and keeps the original elements immutable", () => {
    const elements = [image("a"), image("b"), invert(), image("c")];
    const before = structuredClone(elements);
    const tree = buildStudioLiveAdjustmentRenderTree(elements, () => true);
    expect(tree.map((node) => node.id)).toEqual(["adjust", "c"]);
    expect(tree[0]).toMatchObject({ kind: "adjustment", children: [{ id: "a" }, { id: "b" }] });
    expect(elements).toEqual(before);
    expect(tree[0]?.kind === "adjustment" && tree[0].element).toBe(elements[2]);
  });
  it("clips the prior composite without reapplying earlier adjustments to all sources", () => {
    const first = invert(); const second = { ...invert(), id: "second", adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    const tree = buildStudioLiveAdjustmentRenderTree([image("a"), first, image("b"), second], () => true);
    expect(tree.map((node) => node.id)).toEqual(["adjust", "second"]);
    expect(tree[1]).toMatchObject({ children: [{ kind: "content", id: "b" }] });
    const stacked = buildStudioLiveAdjustmentRenderTree([image("a"), first, second], () => true);
    expect(stacked[0]).toMatchObject({ children: [{ kind: "adjustment", id: "adjust", children: [{ id: "a" }] }] });
  });
  it("retains the clipped source blend/eraser operation outside the isolated filter composite", () => {
    const correction = { ...invert(), adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    const multiply = buildStudioLiveAdjustmentRenderTree([image("a"), { ...image("b"), blendMode: "multiply" }, correction], () => true);
    expect(multiply[1]).toMatchObject({ composite: "multiply", isolatedSource: true });
    const eraser: El = { id: "erase", type: "draw", kind: "freehand", mode: "eraser", brush: "pen", points: [1, 2, 3, 4], stroke: "#fff", strokeWidth: 2 };
    expect(buildStudioLiveAdjustmentRenderTree([image("a"), eraser, correction], () => true)[1]).toMatchObject({ composite: "destination-out" });
    // The existing Layer > Clipping command remains authoritative when it toggles clipBelow.
    expect(buildStudioLiveAdjustmentRenderTree([image("a"), image("b"), { ...invert(), clipBelow: true }], () => true)[1]).toMatchObject({ children: [{ id: "b" }] });
  });
  it.each([{ version: 2, entries: [] }, { version: 1, entries: [{ id: "bad", engine: "missing-engine", enabled: true, params: {} }] }])("rejects a malformed graph program instead of silently displaying an empty stack: %j", (smartFilters) => {
    expect(() => parseStudioProjectFile(project([{ ...invert(), smartFilters }]))).toThrow();
  });
  it("limits grouped adjustments to their folder while root adjustments include preceding folders", () => {
    const tree = buildStudioLiveAdjustmentRenderTree([image("a"), { ...image("b"), groupId: "folder" }, { ...invert(), groupId: "folder" }, { ...invert(), id: "root" }], () => true);
    expect(tree[0]).toMatchObject({ id: "root", children: [{ id: "a" }, { id: "folder", children: [{ id: "adjust", children: [{ id: "b" }] }] }] });
  });
  it("visibility and reorder change actual input scope instead of a stale cached graph", () => {
    const adjustment = invert();
    const visible = (element: El) => !element.hidden;
    expect(buildStudioLiveAdjustmentRenderTree([image("a"), { ...adjustment, hidden: true }], visible).map((node) => node.id)).toEqual(["a"]);
    expect(buildStudioLiveAdjustmentRenderTree([adjustment, image("a")], visible)[0]).toMatchObject({ kind: "adjustment", children: [] });
    expect(buildStudioLiveAdjustmentRenderTree([{ ...image("a"), hidden: true }, adjustment], visible)[0]).toMatchObject({ children: [] });
  });
  it.each([{ version: 2, scope: "composite-below" }, { version: 1, scope: "all" }, { version: 1, scope: "clip-previous", pixels: [1] }, null])("rejects unsupported metadata at project/CRDT/asset admission: %j", (metadata) => {
    expect(StudioLiveAdjustmentMetadataSchema.safeParse(metadata).success).toBe(false);
    const element = { ...invert(), adjustmentLayer: metadata };
    expect(() => parseStudioProjectFile(project([element]))).toThrow(/보정 레이어/);
    expect(() => createStudioWorkAssetInitialImageDescriptor(element)).toThrow();
    expect(() => validateStudioCrdtSceneElementPayload({ version: 1, type: "reference", props: { elementType: "image", x: 0, y: 0, width: 800, height: 1080, rotation: 0, adjustmentLayer: metadata as StudioCrdtJsonValue } })).toThrow();
  });
  it("roundtrips the graph and ordered filters through actual JSON, archive and strict CRDT admission", async () => {
    const element = invert();
    element.smartFilters.entries.push({ id: "second", engine: "invert", enabled: true, params: {} });
    const document = parseStudioProjectFile(project([image("source"), element]));
    const reopened = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(document)));
    expect(reopened.pagesList[0]!.elements[1]).toEqual(element);
    const archived = await buildStudioProjectArchive({ project: document }, { crc32ExecutionMode: "direct-headless" });
    const imported = await importStudioProjectArchive(archived.blob);
    expect(imported.project.pagesList[0]!.elements[1]).toMatchObject({ adjustmentLayer: element.adjustmentLayer, smartFilters: element.smartFilters });
    const descriptor = createStudioWorkAssetInitialImageDescriptor(element);
    expect(descriptor.element.adjustmentLayer).toEqual(element.adjustmentLayer);
    const payload = validateStudioCrdtSceneElementPayload({ version: 1, type: "reference", props: { elementType: "image", x: 0, y: 0, width: 800, height: 1080, rotation: 0, smartFilters: descriptor.element.smartFilters!, adjustmentLayer: descriptor.element.adjustmentLayer! } });
    expect(payload.props.adjustmentLayer).toEqual(element.adjustmentLayer);
  });
  it.each(STUDIO_ADJUSTMENT_ENGINE_IDS)("preserves the actual %s manager engine through immutable descriptor and CRDT", (engine) => {
    const element = { ...invert(), smartFilters: { version: 1 as const, entries: [{ id: "effect", engine, enabled: true, opacity: 0.25, params: studioAdjustmentDefaultParams(engine) }] } };
    const descriptor = createStudioWorkAssetInitialImageDescriptor(element);
    expect(descriptor.element.smartFilters).toEqual(element.smartFilters);
    const payload = validateStudioCrdtSceneElementPayload({ version: 1, type: "reference", props: { elementType: "image", x: 0, y: 0, width: 800, height: 1080, rotation: 0, smartFilters: element.smartFilters, adjustmentLayer: element.adjustmentLayer } });
    expect(payload.props.smartFilters).toEqual(element.smartFilters);
  });
  it("does not hand a live adjustment document to a renderer that only knows raster/vector elements", () => {
    expect(studioDocumentAllowsKonvaHide([invert()], ["adjust"])).toBe(false);
  });
});

describe("actual cache compositor pixels", () => {
  it.each([0, 0.5, 1])("matches asynchronous CPU output with mask and layer opacity %s", async (opacity) => {
    const element = { ...invert(), opacity };
    const source = { revision: "source-1", width: 2, height: 1, renderKinds: ["group" as const], imageData: { width: 2, height: 1, data: new Uint8ClampedArray([10, 40, 90, 128, 128, 20, 80, 255]) } };
    const original = source.imageData.data.slice();
    const mask = { id: "adjust:mask", revision: "mask-1", width: 2, height: 1, data: new Uint8ClampedArray([255, 0]) };
    const recipe = createStudioAdjustmentLayerRuntimeRecipe({ plan: createStudioLiveAdjustmentPlan(element, ["source"], true), source, masks: [mask] });
    const sync = executeStudioAdjustmentLayerRuntimeSync(recipe, source, { masks: [mask] });
    const async = await executeStudioAdjustmentLayerRuntime(recipe, source, { masks: [mask] });
    expect(sync).toEqual(async);
    expect([...sync.imageData.data.slice(4)]).toEqual([128, 20, 80, 255]);
    expect(sync.imageData.data[3]).toBe(128);
    expect(sync.imageData.data[0]).toBe(Math.round(10 + 235 * opacity));
    expect(source.imageData.data).toEqual(original);
  });
  it.each(STUDIO_BLEND_MODE_IDS)("레이어에 걸 수 있는 %s 모드로 보정한 그림을 얹는다", (blendMode) => {
    const colors = [[10, 40, 90, 255], [128, 20, 200, 255], [250, 240, 3, 128]] as const;
    const source = { revision: 1, width: colors.length, height: 1, renderKinds: ["group" as const], imageData: { width: colors.length, height: 1, data: new Uint8ClampedArray(colors.flat()) } };
    for (const opacity of [1, 0.4]) {
      const recipe = createStudioAdjustmentLayerRuntimeRecipe({ plan: createStudioLiveAdjustmentPlan({ ...invert(), blendMode, opacity }, ["source"], false), source });
      const { data } = executeStudioAdjustmentLayerRuntimeSync(recipe, source).imageData;
      colors.forEach(([red, green, blue, alpha], index) => {
        const base = [red, green, blue] as const;
        const filtered = [255 - red, 255 - green, 255 - blue] as const;
        const blended = blendMode === "invert" ? filtered : blendAdjustmentRgb(resolveAdjustmentCompositeBlendMode(blendMode), base, filtered);
        base.forEach((value, channel) => {
          // 더하기(발광)은 화면처럼 불투명도를 곱한 빛을 더한 뒤에 자른다.
          const wanted = blendMode === "lighter" ? Math.min(255, value + filtered[channel]! * opacity) : value + (blended[channel]! - value) * opacity;
          expect(Math.abs(data[index * 4 + channel]! - wanted), `${blendMode} ${opacity}`).toBeLessThanOrEqual(0.51);
        });
        expect(data[index * 4 + 3]).toBe(alpha);
      });
    }
  });
  it("모르는 모드는 보통으로 바꾸지 않고 오류로 알린다", () => {
    for (const blendMode of ["marker", "destination-out", "no-such-mode"]) {
      expect(() => createStudioLiveAdjustmentPlan({ ...invert(), blendMode }, ["source"], false), blendMode).toThrow(/blend mode/u);
    }
  });
  it("rejects cancelled, stale and over-budget synchronous captures without touching original pixels", () => {
    const source = { revision: 1, width: 1, height: 1, renderKinds: ["group" as const], imageData: { width: 1, height: 1, data: new Uint8ClampedArray([10, 20, 30, 0]) } };
    const recipe = createStudioAdjustmentLayerRuntimeRecipe({ plan: createStudioLiveAdjustmentPlan(invert(), ["source"], false), source });
    const controller = new AbortController(); controller.abort();
    expect(() => executeStudioAdjustmentLayerRuntimeSync(recipe, source, { signal: controller.signal })).toThrow(/aborted/);
    expect(() => executeStudioAdjustmentLayerRuntimeSync(recipe, { ...source, revision: 2 })).toThrow(/stale/);
    expect(() => executeStudioAdjustmentLayerRuntimeSync(recipe, source, { limits: { maxWorkingBytes: 1 } })).toThrow(/budget/);
    expect([...source.imageData.data]).toEqual([10, 20, 30, 0]);
  });
});


describe("recovered graph review regressions", () => {
  it("uses a folded adjustment as the alpha source for a normal clipped layer", () => {
    const clipped = { ...image("clipped"), clipBelow: true };
    const tree = buildStudioLiveAdjustmentRenderTree([image("ink"), invert(), clipped], () => true);
    expect(tree[1]).toMatchObject({ kind: "content", clipBase: { kind: "adjustment", children: [{ id: "ink" }] } });
    expect(clipped).not.toHaveProperty("clipBase");
    const withHiddenGap = buildStudioLiveAdjustmentRenderTree([image("ink"), invert(), { ...image("hidden"), hidden: true }, clipped], (element) => !element.hidden);
    expect(withHiddenGap[1]).not.toHaveProperty("clipBase");
  });
  it("클리핑 묶음의 모든 요소가 접어 넣은 보정 결과를 기준으로 삼는다", () => {
    const clipped = (id: string): El => ({ ...image(id), clipBelow: true });
    const tree = buildStudioLiveAdjustmentRenderTree([image("ink"), invert(), clipped("shade"), clipped("light")], () => true);
    expect(tree.map((node) => node.kind === "content" && node.clipBase?.id)).toEqual([false, "adjust", "adjust"]);
    // 문서 조정 레이어에도 자기 그림이 없다. 조정 레이어 자체를 기준으로 그리면 클리핑한 요소가 통째로 사라진다.
    const adjustment = { id: "tone", type: "adjustment", clipToBelow: false } as unknown as El;
    const overElement = buildStudioLiveAdjustmentRenderTree([image("ink"), adjustment, clipped("shade")], () => true);
    expect(overElement[1]).toMatchObject({ kind: "content", clipBase: { kind: "adjustment-el", children: [{ id: "ink" }] } });
  });
  it("아래 하나에만 거는 보정 위의 요소는 보정하기 전의 그림으로 자른다", () => {
    const correction = { ...invert(), adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    const tree = buildStudioLiveAdjustmentRenderTree([image("ink"), correction, { ...image("shade"), clipBelow: true }], () => true);
    expect(tree[0]).toMatchObject({ kind: "adjustment", children: [{ id: "ink" }] });
    expect(tree[1]).toMatchObject({ kind: "content", id: "shade", clipBase: { kind: "content", id: "ink" } });
  });
  it("includes the content-layer master once in root adjustment scope but not an isolated folder", () => {
    const tree = buildStudioLiveAdjustmentRenderTree([image("ink"), invert()], () => true, { underlayId: "master" });
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ kind: "adjustment", children: [{ kind: "underlay", id: "master" }, { id: "ink" }] });
    const folder = buildStudioLiveAdjustmentRenderTree([{ ...image("ink"), groupId: "folder" }, { ...invert(), groupId: "folder" }], () => true, { underlayId: "master" });
    expect(folder[0]).toEqual({ kind: "underlay", id: "master" });
    expect(folder[1]).toMatchObject({ kind: "group", children: [{ children: [{ id: "ink" }] }] });
  });
  it("그룹은 보정이 걸릴 때만 묶는다", () => {
    const inGroup = (element: El, groupId: string): El => ({ ...element, groupId });
    const shade: El = { ...image("shade"), clipBelow: true };
    const build = (...elements: readonly El[]) => buildStudioLiveAdjustmentRenderTree(elements, () => true);
    // 묶음은 그룹을 넘어 이어질 수 있다. 그룹을 노드로 묶으면 화면이 묶음을 한 장으로 합치지 못한다.
    expect(build(inGroup(image("ink"), "a"), inGroup(shade, "a"), image("top"))).toMatchObject([
      { kind: "content", id: "ink" }, { kind: "content", id: "shade", clipBase: { id: "ink" } }, { kind: "content", id: "top" },
    ]);
    expect(build(image("back"), inGroup(image("ink"), "a"), inGroup(invert(), "a"), inGroup(image("top"), "a"), image("front"))).toMatchObject([
      { id: "back" }, { kind: "group", id: "a", children: [{ kind: "adjustment", children: [{ id: "ink" }] }, { id: "top" }] }, { id: "front" },
    ]);
    // 그룹 바로 위에 클리핑한 보정은 그룹의 맨 위 요소가 아니라 그룹 전체에 걸린다.
    const onGroup = { ...invert(), adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    expect(build(image("back"), inGroup(image("ink"), "a"), inGroup(image("top"), "a"), onGroup)).toMatchObject([
      { id: "back" }, { kind: "adjustment", children: [{ kind: "group", children: [{ id: "ink" }, { id: "top" }] }] },
    ]);
  });
  it("합성 폴더는 노드 하나가 되고, 폴더를 기준으로 자른 것은 그 노드를 가리킨다", () => {
    const groups = [
      { id: "lines", name: "선", compositePath: [{ id: "drawing", blendMode: "multiply" }] },
      { id: "paint", name: "색", compositePath: [{ id: "drawing", blendMode: "multiply" }, { id: "paint", opacity: 0.5 }] },
    ];
    const elements: El[] = [
      image("back"), { ...image("pen"), groupId: "lines" }, { ...image("red"), groupId: "paint" }, { ...invert(), groupId: "paint" },
      { ...image("ink"), groupId: "lines" }, { ...image("light"), clipBelow: true },
    ];
    const tree = buildStudioLiveAdjustmentRenderTree(elements, () => true, { groups });
    expect(tree).toMatchObject([
      { kind: "content", id: "back" },
      { kind: "folder", id: "drawing", children: [
        { kind: "content", id: "pen" },
        // 폴더 안의 보정은 그 폴더의 것에만 걸린다. 바깥 폴더의 선에는 닿지 않는다.
        { kind: "folder", id: "paint", folder: { opacity: 0.5 }, children: [{ kind: "adjustment", children: [{ id: "red" }] }] },
        { kind: "content", id: "ink" },
      ] },
      { kind: "content", id: "light", clipBase: { kind: "folder", id: "drawing" } },
    ]);
    expect(tree[2]).toHaveProperty("clipBase", tree[1]);
  });
  it("클리핑한 합성 폴더는 기준을 가리키고, 폴더 위의 보정은 폴더 앞에 놓인 그룹까지 묶지 않는다", () => {
    const groups = [{ id: "sheet", name: "한 장", compositePath: [{ id: "sheet", blendMode: "multiply", clipBelow: true }] }];
    const [ink, pen, red]: El[] = [{ ...image("ink"), groupId: "a" }, { ...image("pen"), groupId: "sheet" }, { ...image("red"), groupId: "a" }];
    const build = (...elements: readonly El[]) => buildStudioLiveAdjustmentRenderTree(elements, () => true, { groups });
    expect(build(ink!, pen!)).toMatchObject([{ id: "ink" }, { kind: "folder", id: "sheet", clipBase: { id: "ink" } }]);
    // 바로 아래 하나에만 거는 보정은 폴더 한 장을 받고, 그 한 장을 폴더의 합성 모드로 얹는다.
    const onFolder = { ...invert(), adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    expect(build(ink!, pen!, onFolder)).toMatchObject([{ kind: "content", id: "ink" }, { kind: "adjustment", composite: "multiply", children: [{ kind: "folder", id: "sheet" }] }]);
    // 폴더를 사이에 두고 갈라진 그룹에서는 보정이 폴더 아래까지 내려가지 않는다.
    expect(build(ink!, pen!, red!, { ...invert(), groupId: "a" })).toMatchObject([
      { kind: "content", id: "ink" }, { kind: "folder", id: "sheet" }, { kind: "group", id: "a", children: [{ kind: "adjustment", children: [{ id: "red" }] }] },
    ]);
  });
  it("클리핑한 보정은 바로 아래에 깔린 마스터 페이지를 거두지 않는다", () => {
    const onMaster = { ...invert(), adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    expect(buildStudioLiveAdjustmentRenderTree([onMaster], () => true, { underlayId: "master" })).toMatchObject([
      { kind: "underlay", id: "master" }, { kind: "adjustment", children: [] },
    ]);
  });
  it("보이는 것이 없는 합성 폴더는 그리지 않고, 떨어져 놓인 같은 폴더는 이름이 겹치지 않는다", () => {
    const groups = [{ id: "a", name: "가", compositePath: [{ id: "sheet" }] }];
    const inSheet = (id: string, hidden = false): El => ({ ...image(id), groupId: "a", ...(hidden ? { hidden } : {}) });
    const build = (...elements: readonly El[]) => buildStudioLiveAdjustmentRenderTree(elements, (element) => !element.hidden, { groups });
    expect(build(inSheet("ink", true), { ...image("light"), clipBelow: true })).toMatchObject([{ id: "light" }]);
    expect(build(inSheet("ink", true), { ...image("light"), clipBelow: true })[0]).not.toHaveProperty("clipBase");
    expect(build(inSheet("ink"), image("top"), inSheet("pen")).map(({ id }) => id)).toEqual(["sheet", "top", "sheet:1"]);
  });
  it("그림의 고침 번호는 폴더의 설정과 기준까지 담고, 같은 나무에 나온 기준은 이름만 적는다", () => {
    const [ink, pen] = [image("ink"), image("pen")].map((element): El => ({ ...element, groupId: "a" }));
    const light: El = { ...image("light"), clipBelow: true };
    const sheet = (opacity: number) => [{ id: "a", name: "가", compositePath: [{ id: "sheet", opacity }] }];
    const [half, faint] = [sheet(0.5), sheet(0.2)];
    const revisionsOf = (groups: typeof half, ...elements: readonly El[]) =>
      buildStudioLiveAdjustmentRenderTree(elements, () => true, { groups }).map((node) => studioLiveAdjustmentRenderRevision(node));
    const before = revisionsOf(half!, ink!, pen!, light);
    expect(revisionsOf(half!, ink!, pen!, light)).toEqual(before);
    // 폴더를 고치면 폴더로 자른 요소의 그림도 달라진다.
    for (const after of [revisionsOf(faint!, ink!, pen!, light), revisionsOf(half!, ink!, { ...pen! }, light)]) {
      expect(after[0]).not.toBe(before[0]);
      expect(after[1]).not.toBe(before[1]);
    }
    const [folded] = revisionsOf(half!, ink!, pen!, light, invert());
    expect(folded).toContain(`${before[0]},`);
    expect(folded!.split(before[0]!)).toHaveLength(2);
  });
  it("keys immutable revisions without reading multi-megabyte source strings", () => {
    const source = image("source");
    Object.defineProperty(source, "src", { get: () => { throw new Error("image payload must not be read for a cache key"); } });
    const adjustment = invert();
    const tree = buildStudioLiveAdjustmentRenderTree([source, adjustment], () => true)[0]!;
    const key = studioLiveAdjustmentRenderRevision(tree);
    expect(key.length).toBeLessThan(150);
    expect(studioLiveAdjustmentRenderRevision(buildStudioLiveAdjustmentRenderTree([source, adjustment], () => true)[0]!)).toBe(key);
    expect(studioLiveAdjustmentRenderRevision(buildStudioLiveAdjustmentRenderTree([source, { ...adjustment, opacity: 0.5 }], () => true)[0]!)).not.toBe(key);
  });
  it("blocks an oversized authored graph before immutable asset admission without dropping its filters", () => {
    const element = invert();
    expect(studioLiveAdjustmentDescriptorError(element, element.smartFilters)).toBeNull();
    const large = { version: 1 as const, entries: Array.from({ length: 24 }, (_, index) => ({ id: `filter-${index}`, engine: "exposure" as const, enabled: true, opacity: 0.5, params: { exposure: 1, gamma: 1.2, offset: 0.1 } })) };
    const snapshot = structuredClone(large);
    expect(studioLiveAdjustmentDescriptorError(element, large)).toMatch(/한도/);
    expect(large).toEqual(snapshot);
    expect(() => createStudioWorkAssetInitialImageDescriptor({ ...element, smartFilters: large })).toThrow();
  });
  it("ignores hidden and zero-opacity adjustments when deciding renderer ownership", () => {
    expect(studioDocumentAllowsKonvaHide([{ ...invert(), hidden: true }], ["owned"])).toBe(true);
    expect(studioDocumentAllowsKonvaHide([{ ...invert(), opacity: 0 }], ["owned"])).toBe(true);
    expect(studioDocumentAllowsKonvaHide([invert()], ["owned"])).toBe(false);
  });
  it.each(["color-dodge", "color-burn", "difference", "exclusion", "hue", "saturation"] as const)("executes the inspector's %s mode with preserved source pixels", (blendMode) => {
    const element = { ...invert(), blendMode };
    const source = { revision: 1, width: 1, height: 1, renderKinds: ["group" as const], imageData: { width: 1, height: 1, data: new Uint8ClampedArray([32, 96, 160, 255]) } };
    const recipe = createStudioAdjustmentLayerRuntimeRecipe({ plan: createStudioLiveAdjustmentPlan(element, ["ink"], false), source });
    const result = executeStudioAdjustmentLayerRuntimeSync(recipe, source);
    expect(result.imageData.data).toHaveLength(4);
    expect(result.imageData.data[3]).toBe(255);
    expect([...source.imageData.data]).toEqual([32, 96, 160, 255]);
    if (blendMode === "color-dodge") expect([...result.imageData.data]).toEqual([255, 255, 255, 255]);
    if (blendMode === "color-burn") expect([...result.imageData.data]).toEqual([0, 0, 0, 255]);
    if (blendMode === "difference") expect([...result.imageData.data]).toEqual([191, 63, 65, 255]);
    if (blendMode === "exclusion") expect([...result.imageData.data]).toEqual([199, 135, 136, 255]);
  });
});
