import { describe, expect, it } from "vitest";

import { validateCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";

import { addCharacterSurfaceInkStroke, createEmptyCharacterSurfaceInkDocument } from "./character-surface-ink";
import { parseCharacterSurfaceInkDocument } from "./character-surface-ink-storage";

function fixture(layerId = "ink") {
  const anchor = { meshAssetId: "face", topologyRevision: "topology-1", primitiveIndex: 0, triangleIndex: 0,
    barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
    skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1 };
  return JSON.parse(JSON.stringify(addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), layerId, {
    strokeId: "stroke-1", meshAssetId: "face", topologyRevision: "topology-1", status: "valid",
    anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }],
    style: { color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0, taperEnd: 0,
      pressureWidth: 0, pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
  })));
}

/** 같은 획을 식별자만 바꿔 여러 개 만든다(시험 전용). */
function withStrokes(document: ReturnType<typeof fixture>, extras: readonly Record<string, unknown>[]) {
  const template = document.layers[0].strokes[0];
  document.layers[0].strokes = extras.map((extra, index) => ({ ...JSON.parse(JSON.stringify(template)), strokeId: `stroke-${index + 1}`, ...extra }));
  return document;
}

describe("surface ink optional fields", () => {
  it("새 필드가 없는 예전 기본 레이어 문서는 그대로 읽힌다", () => {
    const document = fixture("default");
    const parsed = parseCharacterSurfaceInkDocument(JSON.stringify(document));
    expect(parsed).toEqual(document);
    expect(parsed.layers[0]?.strokes[0]).not.toHaveProperty("pairId");
    expect(parsed.layers[0]?.strokes[0]?.style).not.toHaveProperty("colorSource");
  });

  it("색 출처와 대칭 짝을 문서 검증과 같은 방식으로 정리한다", () => {
    const document = withStrokes(fixture("default"), [
      { pairId: "pair:a", style: { ...fixture().layers[0].strokes[0].style, colorSource: "outline" } },
      { pairId: "pair:a", style: { ...fixture().layers[0].strokes[0].style, colorSource: "neon" } },
      { pairId: " bad" },
      { pairId: "pair:b" }, { pairId: "pair:b" }, { pairId: "pair:b" },
    ]);
    const parsed = parseCharacterSurfaceInkDocument(JSON.stringify(document));
    expect(parsed).toEqual(validateCharacterSurfaceInkDocument(document));
    const strokes = parsed.layers[0]?.strokes ?? [];
    expect(strokes.map((stroke) => stroke.pairId)).toEqual(["pair:a", "pair:a", undefined, undefined, undefined, undefined]);
    expect(strokes[0]?.style.colorSource).toBe("outline");
    expect(strokes[1]?.style).not.toHaveProperty("colorSource");
    expect(strokes).toHaveLength(6);
  });

  it("획 식별자가 겹치는 손상된 데이터는 읽지 않는다", () => {
    const document = withStrokes(fixture("default"), [{}, {}]);
    document.layers[0].strokes[1].strokeId = "stroke-1";
    expect(() => parseCharacterSurfaceInkDocument(JSON.stringify(document))).toThrow("3D 펜선 획 식별자가 겹쳐요.");
  });
});

describe("surface ink persisted input validation", () => {
  it.each(["valid", "needs-reprojection", "orphaned"])("preserves complete %s records", (status) => {
    const document = fixture();
    document.layers[0].strokes[0].status = status;
    expect(parseCharacterSurfaceInkDocument(JSON.stringify(document))).toEqual(document);
  });

  it.each([
    ["layer", "layerId"], ["layer", "name"], ["layer", "visible"], ["layer", "locked"],
    ["layer", "opacity"], ["layer", "blendMode"], ["stroke", "strokeId"], ["stroke", "status"],
    ["stroke", "style"], ["stroke", "meshAssetId"], ["stroke", "topologyRevision"],
    ["anchor", "primitiveIndex"], ["anchor", "triangleIndex"], ["anchor", "pressure"], ["anchor", "width"],
    ["anchor", "meshAssetId"], ["anchor", "topologyRevision"], ["style", "color"], ["style", "widthMode"],
    ["style", "baseWidth"], ["style", "opacity"], ["style", "taperStart"], ["style", "taperEnd"],
    ["style", "pressureWidth"], ["style", "pressureOpacity"], ["style", "smoothing"],
    ["style", "surfaceOffset"], ["style", "cap"], ["style", "join"], ["style", "frontFacesOnly"],
  ])("rejects a missing %s.%s instead of importing invisible ink", (kind, field) => {
    const document = fixture();
    const layer = document.layers[0];
    const stroke = layer.strokes[0];
    const record = kind === "layer" ? layer : kind === "stroke" ? stroke : kind === "anchor" ? stroke.anchors[0] : stroke.style;
    delete record[field];
    expect(() => parseCharacterSurfaceInkDocument(JSON.stringify(document))).toThrow();
  });

  it.each([
    ["status", "future"], ["style", null], ["anchors", []],
  ])("rejects malformed stroke %s", (field, value) => {
    const document = fixture();
    document.layers[0].strokes[0][field as string] = value;
    expect(() => parseCharacterSurfaceInkDocument(JSON.stringify(document))).toThrow();
  });

  it.each(["triangleIndex", "primitiveIndex", "pressure", "width"])("rejects invalid anchor %s", (field) => {
    const document = fixture();
    document.layers[0].strokes[0].anchors[0][field] = -1;
    expect(() => parseCharacterSurfaceInkDocument(JSON.stringify(document))).toThrow();
  });
});
