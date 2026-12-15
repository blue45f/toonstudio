/**
 * 눈 하이라이트 모양 5종(G10): 아바타 포지 카탈로그와 같은 식별자 · 이름, 결정론적 마스크, 주 광점 덮임, 가장자리 여백.
 */
import { describe, expect, it } from "vitest";

import { CHARACTER_EYE_HIGHLIGHT_SHAPES } from "../../contracts/character-document/character-eye-highlight";
import { VROID_EYE_HIGHLIGHT_STYLES } from "../../vrm/studio-vroid-atelier-presets";

import {
  CHARACTER_EYE_HIGHLIGHT_MASK_SIZE,
  CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS,
  characterEyeHighlightShapeSpec,
  characterEyeHighlightSvgElements,
  isInsideCharacterEyeHighlightShape,
  rasterizeCharacterEyeHighlightShape,
} from "./character-eye-highlight-shapes";

const SIZE = CHARACTER_EYE_HIGHLIGHT_MASK_SIZE;

describe("눈 하이라이트 모양", () => {
  it("카탈로그 5종의 식별자 · 이름 · 설명을 그대로 쓴다", () => {
    expect(CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS.map((spec) => spec.id)).toEqual([...CHARACTER_EYE_HIGHLIGHT_SHAPES]);
    expect(CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS.map((spec) => spec.id)).toEqual(VROID_EYE_HIGHLIGHT_STYLES.map((style) => style.id));
    for (const spec of CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS) {
      const style = VROID_EYE_HIGHLIGHT_STYLES.find((entry) => entry.id === spec.id);
      expect(spec.labelKo).toBe(style?.labelKo);
      expect(spec.hintKo).toBe(style?.hintKo);
      // 보조 광점 수(카탈로그)만큼 주 광점 밖의 도형이 있다(별빛 링은 고리 + 작은 성광 둘).
      expect(spec.primitives.length - 1).toBe(style?.secondaryCount);
    }
  });

  it("상자 가운데(주 광점)는 모든 모양이 덮고, 상자 테두리 1px 은 비어 있어 텍스처 가장자리가 번지지 않는다", () => {
    for (const spec of CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS) {
      expect(isInsideCharacterEyeHighlightShape(spec, 0, 0), spec.id).toBe(true);
      const mask = rasterizeCharacterEyeHighlightShape(spec);
      expect(mask.length).toBe(SIZE * SIZE);
      expect(mask[(SIZE / 2) * SIZE + SIZE / 2], spec.id).toBe(255);
      for (let index = 0; index < SIZE; index += 1) {
        expect(mask[index], `${spec.id} 아래 줄`).toBe(0);
        expect(mask[(SIZE - 1) * SIZE + index], `${spec.id} 위 줄`).toBe(0);
        expect(mask[index * SIZE], `${spec.id} 왼쪽 줄`).toBe(0);
        expect(mask[index * SIZE + SIZE - 1], `${spec.id} 오른쪽 줄`).toBe(0);
      }
    }
  });

  it("같은 입력은 같은 바이트이고, 다섯 모양은 서로 다르다", () => {
    const masks = CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS.map((spec) => rasterizeCharacterEyeHighlightShape(spec, 64));
    expect(rasterizeCharacterEyeHighlightShape(CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS[0]!, 64)).toEqual(masks[0]);
    const keys = new Set(masks.map((mask) => Buffer.from(mask).toString("base64")));
    expect(keys.size).toBe(5);
    // 마스크의 첫 행은 상자 아래(y = −1)다: 클래식 원형의 보조 광점은 오른쪽 아래(+x, −y)에 있다.
    const classic = rasterizeCharacterEyeHighlightShape(characterEyeHighlightShapeSpec("classic-round"), 64);
    const at = (x: number, y: number) => classic[Math.floor(((y + 1) / 2) * 64) * 64 + Math.floor(((x + 1) / 2) * 64)];
    expect(at(0.6, -0.68)).toBeGreaterThan(200);
    expect(at(-0.6, 0.68)).toBe(0);
  });

  it("미리보기 SVG 는 같은 도형 정의에서 나오고 y 를 뒤집는다", () => {
    const spec = characterEyeHighlightShapeSpec("classic-round");
    const elements = characterEyeHighlightSvgElements(spec);
    expect(elements).toHaveLength(spec.primitives.length);
    expect(elements[0]).toMatchObject({ kind: "circle", cx: 50, cy: 50 });
    expect(elements[1]).toMatchObject({ kind: "circle", cx: 80, cy: 84 });
    const ring = characterEyeHighlightSvgElements(characterEyeHighlightShapeSpec("starlight-ring"));
    expect(ring.map((element) => element.kind)).toEqual(["polygon", "path", "circle", "circle"]);
  });
});
