import { describe, expect, it } from "vitest";

import {
  addCharacterSurfaceInkStroke,
  buildCharacterSurfaceInkRibbon,
  characterSurfaceInkWidthFactor,
  createEmptyCharacterSurfaceInkDocument,
  removeCharacterSurfaceInkStroke,
  type CharacterSurfaceInkAnchor,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkStroke,
  type CharacterSurfaceInkStyle,
  type CharacterTriangleSurface,
} from "./character-surface-ink";

const triangle: CharacterTriangleSurface = {
  positions: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
  normals: [[0, 0, 1], [0, 0, 1], [0, 0, 1]],
  skinIndices: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  skinWeights: [[1, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0]],
};

const style: CharacterSurfaceInkStyle = {
  color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0.3, taperEnd: 0.45, pressureWidth: 0.7,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true,
};

function anchor(along: number, pressure: number, width: number): CharacterSurfaceInkAnchor {
  return {
    meshAssetId: "face", topologyRevision: "topology-1", primitiveIndex: 0, triangleIndex: 0,
    barycentric: [1 - along, along, 0], localNormal: [0, 0, 1], localTangent: [1, 0, 0],
    skinIndices: [0, 0, 0, 0], skinWeights: [1, 0, 0, 0], pressure, width,
  };
}

function stroke(strokeId: string, anchors: readonly CharacterSurfaceInkAnchor[] = [anchor(0.1, 0.5, 1), anchor(0.9, 0.5, 1)]): CharacterSurfaceInkStroke {
  return { strokeId, meshAssetId: "face", topologyRevision: "topology-1", anchors, style, status: "valid" };
}

/** 리팩터링 전 widthAt 의 식을 그대로 옮긴 기준값(같은 결과인지 확인하는 용도). */
function previousWidthFactor(value: Pick<CharacterSurfaceInkStyle, "taperStart" | "taperEnd" | "pressureWidth">, progress: number, pressure: number): number {
  const clamp = (input: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, input));
  const start = value.taperStart <= 0 ? 1 : clamp(progress / value.taperStart, 0, 1);
  const end = value.taperEnd <= 0 ? 1 : clamp((1 - progress) / value.taperEnd, 0, 1);
  const response = 1 + (clamp(pressure, 0, 1) - 0.5) * 2 * clamp(value.pressureWidth, 0, 1);
  return start * end * response;
}

describe("3D 펜선 폭 함수", () => {
  it("끝 가늘기와 필압 반응을 곱한다", () => {
    const flat = { taperStart: 0, taperEnd: 0, pressureWidth: 0 };
    expect(characterSurfaceInkWidthFactor(flat, 0, 0)).toBe(1);
    expect(characterSurfaceInkWidthFactor(flat, 0.5, 1)).toBe(1);
    const tapered = { taperStart: 0.25, taperEnd: 0.5, pressureWidth: 0 };
    expect(characterSurfaceInkWidthFactor(tapered, 0, 0.5)).toBe(0);
    expect(characterSurfaceInkWidthFactor(tapered, 0.125, 0.5)).toBeCloseTo(0.5, 12);
    expect(characterSurfaceInkWidthFactor(tapered, 0.4, 0.5)).toBe(1);
    expect(characterSurfaceInkWidthFactor(tapered, 0.75, 0.5)).toBeCloseTo(0.5, 12);
    expect(characterSurfaceInkWidthFactor(tapered, 1, 0.5)).toBe(0);
    const pressured = { taperStart: 0, taperEnd: 0, pressureWidth: 1 };
    expect(characterSurfaceInkWidthFactor(pressured, 0.5, 0)).toBe(0);
    expect(characterSurfaceInkWidthFactor(pressured, 0.5, 0.5)).toBe(1);
    expect(characterSurfaceInkWidthFactor(pressured, 0.5, 1)).toBe(2);
    expect(characterSurfaceInkWidthFactor(pressured, 0.5, 4)).toBe(2);
    expect(characterSurfaceInkWidthFactor({ ...pressured, pressureWidth: 0.5 }, 0.5, 1)).toBeCloseTo(1.5, 12);
    expect(characterSurfaceInkWidthFactor({ ...pressured, pressureWidth: 3 }, 0.5, 1)).toBe(2);
  });

  it("리팩터링 전 식과 같은 값을 낸다", () => {
    const styles = [
      { taperStart: 0, taperEnd: 0, pressureWidth: 0 },
      { taperStart: 0.08, taperEnd: 0.12, pressureWidth: 0.65 },
      { taperStart: 0.02, taperEnd: 0.6, pressureWidth: 0.9 },
      { taperStart: 1, taperEnd: 1, pressureWidth: 1 },
    ];
    for (const value of styles) {
      for (let progress = 0; progress <= 1; progress += 0.05) {
        for (const pressure of [0, 0.22, 0.5, 0.9, 1]) {
          expect(characterSurfaceInkWidthFactor(value, progress, pressure)).toBeCloseTo(previousWidthFactor(value, progress, pressure), 12);
        }
      }
    }
  });

  it("리본의 좌우 정점 간격이 폭 함수와 같다", () => {
    const anchors = [anchor(0.05, 0.3, 1), anchor(0.25, 0.9, 1.2), anchor(0.45, 0.5, 0.8), anchor(0.65, 1, 1), anchor(0.85, 0.1, 1.5), anchor(0.95, 0.6, 1)];
    const ribbon = buildCharacterSurfaceInkRibbon(stroke("ribbon", anchors), new Map([[0, triangle]]));
    const at = (offset: number) => ribbon.positions[offset] ?? Number.NaN;
    anchors.forEach((item, index) => {
      const left = index * 6;
      const right = left + 3;
      const width = Math.hypot(at(right) - at(left), at(right + 1) - at(left + 1), at(right + 2) - at(left + 2));
      const expected = Math.max(0.00001, item.width * style.baseWidth * characterSurfaceInkWidthFactor(style, index / (anchors.length - 1), item.pressure));
      expect(width).toBeCloseTo(expected, 6);
    });
  });
});

describe("3D 펜선 획 지우기", () => {
  function lockedDocument(): CharacterSurfaceInkDocument {
    const document = addCharacterSurfaceInkStroke(addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", stroke("open")), "locked", stroke("kept"));
    return { version: 1, layers: document.layers.map((layer) => layer.layerId === "locked" ? { ...layer, locked: true } : layer) };
  }

  it("잠긴 레이어의 획은 지우지 않고, 바뀐 것이 없으면 같은 문서를 돌려준다", () => {
    const document = lockedDocument();
    expect(removeCharacterSurfaceInkStroke(document, "kept")).toBe(document);
    expect(removeCharacterSurfaceInkStroke(document, "missing")).toBe(document);
    const removed = removeCharacterSurfaceInkStroke(document, "open");
    expect(removed.layers[0]?.strokes).toHaveLength(0);
    expect(removed.layers[1]).toBe(document.layers[1]);
  });
});
