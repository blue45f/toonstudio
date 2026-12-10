import Module from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseStudioProceduralSvgSource, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import type { El } from "../../studio-element-model";
import { createStudioEngineVectorGeometryProvider } from "../../render/studio-engine-vector-geometry-provider";
import { buildSmartEditorBubbleAsset, buildSmartEditorMergedBubbleAsset, type StudioSmartEditorAsset } from "../studio-smart-editor-insertion";
import { buildSmartCharacterSvgAsset, createSmartEditorCharacterState } from "../studio-smart-character-svg";
import { createDefaultEdProceduralBubbleParams } from "../studio-smart-editor-magic-suite";
import { buildStudioProceduralSvgAsset } from "../studio-procedural-svg-render";
import { planStudioSelectedProceduralBubbleMerge } from "../studio-procedural-svg-selection";
import { readStudioProceduralSvgViewBox, studioProceduralImageMatrix, studioProceduralSvgPoint,
  transformStudioProceduralSvgPath } from "../studio-procedural-svg-transform";

interface NodeModuleLoader { _load(request: string, parent: unknown, isMain: boolean): unknown; }
const loader = Module as unknown as NodeModuleLoader;
const originalLoad = loader._load;
beforeAll(() => {
  loader._load = function loadWithoutOptionalJsdom(request, parent, isMain) {
    if (request === "jsdom") throw new Error("Paper geometry test omits optional jsdom");
    return originalLoad.call(this, request, parent, isMain);
  };
});
afterAll(() => { loader._load = originalLoad; });

function sourceOf(asset: StudioSmartEditorAsset): StudioProceduralSvgSource {
  const source = parseStudioProceduralSvgSource(asset.proceduralSvg);
  if (!source) throw new Error("생성 원본 누락");
  return source;
}
function image(id: string, asset: StudioSmartEditorAsset, x = 0): Extract<El, { type: "image" }> & { proceduralSvg: StudioProceduralSvgSource } {
  return { id, type: "image", src: `procedural-svg://${id}`, x, y: 0, width: asset.width,
    height: asset.height, rotation: 0, proceduralSvg: sourceOf(asset) };
}

describe("벡터 생성 원본 재구성", () => {
  it("각 모양과 연결 말풍선을 JSON 원본만으로 동일하게 복원한다", async () => {
    for (const shape of ["Rectangle", "Ellipse", "Thought", "Shout", "SelfTalk", "Squircle"] as const) {
      const asset = buildSmartEditorBubbleAsset({ ...createDefaultEdProceduralBubbleParams(shape), tailTipOffset: [-310, 225] });
      const reopened = await buildStudioProceduralSvgAsset(JSON.parse(JSON.stringify(sourceOf(asset))));
      expect(reopened).toEqual(asset);
    }
    const merged = await buildSmartEditorMergedBubbleAsset(createDefaultEdProceduralBubbleParams("SelfTalk"), 3);
    expect((await buildStudioProceduralSvgAsset(JSON.parse(JSON.stringify(sourceOf(merged))))).svg).toBe(merged.svg);
  });

  it("캐릭터 16파트 설정과 숨김을 보존하고 기존 3자리 색을 명시적으로 정규화한다", async () => {
    const base = createSmartEditorCharacterState();
    const asset = buildSmartCharacterSvgAsset({ ...base, flipY: true, viewDirection: "side", headAngleDeg: -25,
      partPresets: { ...base.partPresets, glasses: "none", face_shape: "03" },
      partColorsHex: { ...base.partColorsHex, front_hair: "#abc" } });
    const source = sourceOf(asset);
    if (source.kind !== "character") throw new Error("캐릭터 원본 필요");
    expect(Object.keys(source.state.partPresets)).toHaveLength(16);
    expect(source.state.partColorsHex.front_hair).toBe("#aabbcc");
    expect(asset.svg).not.toContain('id="character-glasses"');
    expect(asset.svg).toContain('width="78" height="82"');
    expect(await buildStudioProceduralSvgAsset(JSON.parse(JSON.stringify(source)))).toEqual(asset);
  });

  it("입력 객체를 별도 원본으로 보관하고 알 수 없는 생성기 버전은 거부한다", () => {
    const params = { ...createDefaultEdProceduralBubbleParams("Shout"), width: 260 };
    const asset = buildSmartEditorBubbleAsset(params);
    params.width = 500;
    const source = sourceOf(asset);
    expect(source.kind === "bubble" ? source.params.width : 0).toBe(260);
    expect(parseStudioProceduralSvgSource({ ...source, generatorVersion: 2 })).toBeNull();
  });
});

describe("실제 선택 말풍선 합집합", () => {
  it("비균등 크기·회전·양축 반전·SVG meet 여백을 실제 경로의 위치에 적용한다", async () => {
    const params = { ...createDefaultEdProceduralBubbleParams("Ellipse"), hasTail: false };
    const asset = buildSmartEditorBubbleAsset(params);
    const left = { ...image("left", asset, -100), y: 75, width: asset.width * 1.7, height: asset.height * 0.6, rotation: 33, flipped: true };
    const right = { ...image("right", asset, 600), y: -80, rotation: -70, flippedY: true };
    const input = [left, right];
    const before = JSON.stringify(input);
    const plan = await planStudioSelectedProceduralBubbleMerge(input);
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error(plan.reason);
    expect(JSON.stringify(input)).toBe(before);
    expect(plan.survivorId).toBe("left");
    expect(plan.removedIds).toEqual(["right"]);
    expect(plan.placement).toMatchObject({ rotation: 0, flipped: false, flippedY: false });
    const expected = input.map((element) => {
      const matrix = studioProceduralImageMatrix(element, readStudioProceduralSvgViewBox(asset.svg), asset);
      const center = studioProceduralSvgPoint(matrix, params.width / 2, params.height / 2);
      const rx = params.width / 2 - 8, ry = params.height / 2 - 8;
      const extentX = Math.hypot(matrix[0] * rx, matrix[2] * ry);
      const extentY = Math.hypot(matrix[1] * rx, matrix[3] * ry);
      return { minX: center[0] - extentX, maxX: center[0] + extentX, minY: center[1] - extentY, maxY: center[1] + extentY };
    });
    const provider = createStudioEngineVectorGeometryProvider();
    try {
      const parsed = await provider.execute({ operation: "parse", pathData: plan.asset.svg.match(/\bd="([^"]+)"/u)?.[1] ?? "" });
      if (!parsed.ok) throw new Error(parsed.detail);
      expect(parsed.artifact.bounds.minX).toBeCloseTo(Math.min(...expected.map((value) => value.minX)), 0);
      expect(parsed.artifact.bounds.maxX).toBeCloseTo(Math.max(...expected.map((value) => value.maxX)), 0);
      expect(parsed.artifact.bounds.minY).toBeCloseTo(Math.min(...expected.map((value) => value.minY)), 0);
      expect(parsed.artifact.bounds.maxY).toBeCloseTo(Math.max(...expected.map((value) => value.maxY)), 0);
      expect(parsed.artifact.contours.every((contour) => contour.closed)).toBe(true);
      expect(plan.placement.x).toBeLessThan(parsed.artifact.bounds.minX - 1.25);
      expect(plan.placement.y).toBeLessThan(parsed.artifact.bounds.minY - 1.25);
    } finally { provider.dispose(); }
    expect(await buildStudioProceduralSvgAsset(sourceOf(plan.asset))).toEqual(plan.asset);
  });

  it("이미 연결된 원본도 변환을 합성하고 원본 합계 5개 제한을 지킨다", async () => {
    const params = { ...createDefaultEdProceduralBubbleParams("Rectangle"), hasTail: false };
    const merged = await buildSmartEditorMergedBubbleAsset(params, 2);
    const one = buildSmartEditorBubbleAsset(params);
    const plan = await planStudioSelectedProceduralBubbleMerge([
      { ...image("joined", merged), x: 400, y: 160, rotation: 90, flippedY: true }, image("one", one, 450),
    ]);
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error(plan.reason);
    const source = sourceOf(plan.asset);
    expect(source.kind === "merged-bubble" ? source.parts.length : 0).toBe(3);
    expect(await buildStudioProceduralSvgAsset(source)).toEqual(plan.asset);
    const tooMany = await planStudioSelectedProceduralBubbleMerge([
      image("a", plan.asset), image("b", merged), image("c", one),
    ]);
    expect(tooMany).toMatchObject({ ok: false });
    if (!tooMany.ok) expect(tooMany.reason).toContain("최대 5개");
  });

  it("원본 없는 SVG·잠금·다른 컷·마스크·불투명도 변경을 묵시적으로 삭제하지 않는다", async () => {
    const asset = buildSmartEditorBubbleAsset(createDefaultEdProceduralBubbleParams());
    const a = image("a", asset);
    const b = image("b", asset, 100);
    const { proceduralSvg: _source, ...plain } = b;
    for (const invalid of [plain, { ...b, locked: true }, { ...b, frameClipId: "different" },
      { ...b, maskSrc: "memory://mask" }, { ...b, opacity: 0.5 }, { ...b, skewX: 12 },
      { ...b, psdRasterSourceId: "authored-lineage" }]) {
      expect((await planStudioSelectedProceduralBubbleMerge([a, invalid])).ok).toBe(false);
    }
    expect((await planStudioSelectedProceduralBubbleMerge([a, a])).ok).toBe(false);
  });
});

describe("SVG 경로 아핀 변환", () => {
  it("상대 이동과 별도 닫힌 윤곽을 보존하며 좌표를 회전·이동한다", () => {
    const transformed = transformStudioProceduralSvgPath("M 0 0 h 10 v 10 h -10 z m 20 20 l 5 0 0 5 -5 0 z", [0, 1, -1, 0, 30, 40]);
    expect(transformed).toBe("M 30 40 L 30 50 L 20 50 L 20 40 Z M 10 60 L 10 65 L 5 65 L 5 60 Z");
    expect(() => transformStudioProceduralSvgPath("M 0 0 A 10 10 0 0 1 20 0 Z", [1, 0, 0, 1, 0, 0])).toThrow();
  });
  it("고유 크기와 뷰박스 비율이 다를 때 중앙 여백까지 보존한다", () => {
    const matrix = studioProceduralImageMatrix({ x: 10, y: 20, width: 200, height: 50, rotation: 0, flipped: true },
      { x: -10, y: -20, width: 100, height: 100 }, { width: 200, height: 100 });
    expect(studioProceduralSvgPoint(matrix, -10, -20)).toEqual([160, 20]);
    expect(studioProceduralSvgPoint(matrix, 90, 80)).toEqual([60, 70]);
  });
});
