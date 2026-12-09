import Module from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSmartEditorBubbleAsset, buildSmartEditorCutAsset, buildSmartEditorMergedBubbleAsset } from "../studio-smart-editor-insertion";
import { buildSmartCharacterSvgAsset, createSmartEditorCharacterState } from "../studio-smart-character-svg";
import { buildEdEditableCutSvgPath, createDefaultEdProceduralBubbleParams, ED_SMART_CHARACTER_PART_SLOTS, generateEdProceduralSpeechBubbleSvgPath, mergeEdSpeechBubbles } from "../studio-smart-editor-magic-suite";
import { createStudioEngineVectorGeometryProvider } from "../../render/studio-engine-vector-geometry-provider";

interface NodeModuleLoader { _load(request: string, parent: unknown, isMain: boolean): unknown; }
const loader = Module as unknown as NodeModuleLoader;
const originalLoad = loader._load;

// 기존 기하 공급자 회귀 검사와 같은 headless Paper 환경을 사용한다.
beforeAll(() => {
  loader._load = function loadWithoutOptionalJsdom(request, parent, isMain) {
    if (request === "jsdom") throw new Error("Paper geometry test omits optional jsdom");
    return originalLoad.call(this, request, parent, isMain);
  };
});
afterAll(() => { loader._load = originalLoad; });

describe("맞춤 벡터 요소의 원고 삽입 입력", () => {
  it("말풍선 모양·분산·꼬리와 SVG 실제 크기를 유지한다", () => {
    const params = { ...createDefaultEdProceduralBubbleParams("Shout", "Fury"), numPoints: 40, sharpness: 4, radiusVariance: 0.75 };
    const asset = buildSmartEditorBubbleAsset(params);
    expect(asset.svg).not.toBe(buildSmartEditorBubbleAsset(createDefaultEdProceduralBubbleParams("Shout", "Fury")).svg);
    expect(asset.svg).toContain(`width="${asset.width}" height="${asset.height}"`);
    expect(asset.width).toBeGreaterThan(params.width);
    expect(asset.height).toBeGreaterThan(params.height);
    expect(asset.svg).not.toContain("<text");
    expect(buildSmartEditorBubbleAsset({ ...params, tailTipOffset: [0, -180] }).svg).toContain('viewBox="-28.8 -154.8');
    expect(() => buildSmartEditorBubbleAsset({ ...params, width: Number.NaN })).toThrow();
  });

  it("2~5개 말풍선의 실제 위치를 합집합으로 계산하고 유효한 닫힌 SVG를 만든다", async () => {
    const params = { ...createDefaultEdProceduralBubbleParams("Ellipse"), hasTail: false };
    const provider = createStudioEngineVectorGeometryProvider();
    try {
      for (const count of [2, 5]) {
        const asset = await buildSmartEditorMergedBubbleAsset(params, count);
        const path = asset.svg.match(/\bd="([^"]+)"/u)?.[1] ?? "";
        expect(path).not.toContain("/*");
        const parsed = await provider.execute({ operation: "parse", pathData: path });
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) throw new Error(parsed.detail);
        expect(parsed.artifact.subpathCount).toBe(1);
        expect(parsed.artifact.bounds.width).toBeGreaterThan(params.width);
        expect(parsed.artifact.bounds.width).toBeCloseTo(params.width - 16 + (count - 1) * params.width * 0.4, 1);
        expect(asset.width).toBeGreaterThan(parsed.artifact.bounds.width);
      }
    } finally { provider.dispose(); }
    await expect(buildSmartEditorMergedBubbleAsset(params, 6)).rejects.toThrow();
  });

  it("컷 모서리 반경이 실제 곡선에 반영되고 비정상·중복 꼭짓점은 거부한다", async () => {
    const asset = buildSmartEditorCutAsset(32);
    expect(asset.svg).toContain(" Q ");
    expect(asset.svg).not.toContain("/*");
    expect(asset.svg).not.toBe(buildSmartEditorCutAsset(0).svg);
    const provider = createStudioEngineVectorGeometryProvider();
    try {
      const path = asset.svg.match(/\bd="([^"]+)"/u)?.[1] ?? "";
      const parsed = await provider.execute({ operation: "parse", pathData: path });
      expect(parsed.ok).toBe(true);
    } finally { provider.dispose(); }
    expect(buildEdEditableCutSvgPath([
      { x: 0, y: 0, cornerRadius: 8 }, { x: 0, y: 0, cornerRadius: 8 }, { x: 20, y: 20, cornerRadius: 8 },
    ])).toBe("");
  });

  it("여섯 모양과 임의 위치를 실제 합집합으로 처리하고 잘못된 위치는 거부한다", async () => {
    const provider = createStudioEngineVectorGeometryProvider();
    try {
      for (const shape of ["Rectangle", "Ellipse", "Thought", "Shout", "SelfTalk", "Squircle"] as const) {
        const params = { ...createDefaultEdProceduralBubbleParams(shape), hasTail: false };
        const bubbles = [
          { id: "left", params, offsetX: -50, offsetY: -30 },
          { id: "right", params, offsetX: 46, offsetY: -12 },
        ];
        const result = await mergeEdSpeechBubbles(bubbles);
        expect(result.merged).toBe(true);
        expect(result.sourceBubbleIds).toEqual(["left", "right"]);
        expect(result.compoundSvgPathD).not.toContain("/*");
        const parsed = await provider.execute({ operation: "parse", pathData: result.compoundSvgPathD });
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) throw new Error(parsed.detail);
        expect(parsed.artifact.bounds.minX).toBeLessThan(0);
        expect(parsed.artifact.bounds.width).toBeGreaterThan(params.width);
        const invalid = await mergeEdSpeechBubbles([{ ...bubbles[0], offsetX: Number.NaN }, bubbles[1]]);
        expect(invalid.merged).toBe(false);
        expect(invalid.compoundSvgPathD).toBe("");
      }
    } finally { provider.dispose(); }
  });

  it("캐릭터의 파트·색·방향·회전·반전이 SVG에 들어가고 직렬화 후에도 동일하다", () => {
    const state = createSmartEditorCharacterState();
    const before = buildSmartCharacterSvgAsset(state);
    const changed = { ...state, headAngleDeg: 30, bodyAngleDeg: -12, flipX: true,
      partColorsHex: { ...state.partColorsHex, front_hair: "#e34a68" },
      partPresets: { ...state.partPresets, glasses: "glasses-02" } };
    const after = buildSmartCharacterSvgAsset(changed);
    expect(after.svg).not.toBe(before.svg);
    expect(after.svg).toContain("#e34a68");
    expect(after.svg).toContain("rotate(30 150 160)");
    expect(after.svg).toContain("rotate(-12 150 245)");
    expect(after.svg).toContain("scale(-1 1)");
    expect(after.svg).toContain('id="character-glasses"');
    expect(buildSmartCharacterSvgAsset({ ...changed, viewDirection: "back" }).svg).not.toContain('id="character-face_expression"');
    expect(buildSmartCharacterSvgAsset({ ...changed, viewDirection: "side" }).svg).not.toBe(after.svg);
    expect(JSON.parse(JSON.stringify(after))).toEqual(after);
    const allParts = { ...state.partPresets };
    for (const slot of ED_SMART_CHARACTER_PART_SLOTS) allParts[slot] = `${slot}-01`;
    const all = buildSmartCharacterSvgAsset({ ...state, partPresets: allParts });
    for (const slot of ED_SMART_CHARACTER_PART_SLOTS) expect(all.svg).toContain(`id="character-${slot}"`);
    expect(() => buildSmartCharacterSvgAsset({ ...state, partColorsHex: { ...state.partColorsHex, body: 'url(https://example.test/tracker)' } })).toThrow();
  });

  it("독백 말풍선의 가시 수·길이·편차·안쪽 비율·밑변 폭을 닫힌 경로에 반영한다", async () => {
    const base = createDefaultEdProceduralBubbleParams("SelfTalk");
    const original = generateEdProceduralSpeechBubbleSvgPath(base);
    const provider = createStudioEngineVectorGeometryProvider();
    try {
      for (const patch of [{ numPoints: 36 }, { normalLength: 75 }, { lengthVariance: 0.9 }, { innerRatio: 0.5 }, { taperWidth: 10 }]) {
        const changed = generateEdProceduralSpeechBubbleSvgPath({ ...base, ...patch });
        expect(changed.bodyPathD).not.toBe(original.bodyPathD);
        const parsed = await provider.execute({ operation: "parse", pathData: changed.bodyPathD });
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) throw new Error(parsed.detail);
        expect(parsed.artifact.subpathCount).toBe(1);
        expect(parsed.artifact.contours.length).toBeGreaterThan(0);
        expect(parsed.artifact.contours.every((contour) => contour.closed)).toBe(true);
      }
    } finally { provider.dispose(); }
    const dash = generateEdProceduralSpeechBubbleSvgPath({ ...base, normalSpacing: 17 });
    expect(dash.strokeDasharray).not.toBe(original.strokeDasharray);
    expect(buildSmartEditorBubbleAsset({ ...base, normalSpacing: 17 }).svg).toContain('stroke-dasharray="17 4"');
  });

  it("긴 가시와 병합 결과를 출력 영역 안에 보존하고 합집합 뒤에도 점선 설정을 유지한다", async () => {
    const params = { ...createDefaultEdProceduralBubbleParams("SelfTalk"), normalLength: 120, lengthVariance: 1, innerRatio: 0.95, taperWidth: 12, normalSpacing: 17 };
    const provider = createStudioEngineVectorGeometryProvider();
    try {
      for (const asset of [buildSmartEditorBubbleAsset(params), await buildSmartEditorMergedBubbleAsset(params, 3)]) {
        const path = asset.svg.match(/\bd="([^"]+)"/u)?.[1] ?? "";
        const viewBox = asset.svg.match(/\bviewBox="([^"]+)"/u)?.[1]?.split(" ").map(Number);
        if (!viewBox || viewBox.length !== 4) throw new Error("SVG 출력 영역 없음");
        const parsed = await provider.execute({ operation: "parse", pathData: path });
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) throw new Error(parsed.detail);
        const bounds = parsed.artifact.bounds;
        expect(bounds.width).toBeGreaterThan(params.width);
        expect(bounds.height).toBeGreaterThan(params.height);
        expect(bounds.minX - 1.25).toBeGreaterThanOrEqual(viewBox[0]);
        expect(bounds.minY - 1.25).toBeGreaterThanOrEqual(viewBox[1]);
        expect(bounds.maxX + 1.25).toBeLessThanOrEqual(viewBox[0] + viewBox[2]);
        expect(bounds.maxY + 1.25).toBeLessThanOrEqual(viewBox[1] + viewBox[3]);
        expect(parsed.artifact.contours.every((contour) => contour.closed)).toBe(true);
        expect(asset.svg).toContain('stroke-dasharray="17 24"');
      }
    } finally { provider.dispose(); }
  });
});
