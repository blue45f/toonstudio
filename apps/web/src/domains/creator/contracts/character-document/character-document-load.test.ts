import { expect, it, vi } from "vitest";

import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../../character-platform/document/character-document";
import { createEmptyCharacterRecipe } from "../../character-platform/sculpt-workspace/character-sculpt-recipe";

import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "./character-document";

// 일반 원고를 여는 동안 3D 렌더링 모듈을 요청하면 테스트가 즉시 실패한다.
vi.mock("./character-geometry-stroke", () => { throw new Error("입체 획 편집기가 먼저 열렸습니다."); });
vi.mock("./character-surface-ink", () => { throw new Error("표면 선화 편집기가 먼저 열렸습니다."); });
vi.mock("./character-groom-document", () => { throw new Error("헤어 편집기가 먼저 열렸습니다."); });

it("캐릭터 도구를 열지 않고 저장한 헤어와 획을 검사하고 손상된 문서도 거른다", () => {
  const recipe = createEmptyCharacterRecipe();
  const character = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "portrait", model: { assetId: "portrait", assetVersion: "1", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-12-12T00:00:00.000Z",
  }));
  const saved = serializeCharacterDocumentV3(character);
  expect(serializeCharacterDocumentV3(parseCharacterDocumentV3(JSON.parse(saved)))).toBe(saved);
  for (const key of ["groom", "surfaceInk", "geometryStrokes"] as const) {
    expect(() => parseCharacterDocumentV3({ ...character, [key]: { ...character[key], version: -1 } })).toThrow();
  }
});
