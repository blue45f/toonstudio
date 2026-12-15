import { describe, expect, it } from "vitest";
import { isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement } from "@toonstudio/contracts/studio-auto-color-layer-pair";
import { parseStudioWorkAssetStructuredEditValue, StudioWorkAssetElementSchema } from "@toonstudio/contracts/studio-work-asset-contract";
import { parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import { buildStudioAutoColorLayerPairCommit } from "./studio-auto-color-layer-pair-commit";
import { AUTO_COLOR_TEST_PNG, autoColorPairProject, createAutoColorPairFixture } from "./studio-auto-color-layer-pair-test-fixture";

function pair() {
  const value = createAutoColorPairFixture()[1]?.autoColorLayerPair;
  if (!value) throw new Error("관계 없음");
  return value;
}
function wireElement() {
  return { id: "color-result-1", type: "image" as const, x: 0, y: 0, width: 1, height: 1, rotation: 0, autoColorLayerPair: pair() };
}

describe("자동채색 결과의 공유 관계 계약", () => {
  it("두 출력만 같은 관계를 가지고 원본의 기존 metadata는 덮어쓰지 않는다", () => {
    const prior = { kind: "studio-auto-color-layer-pair" as const, version: 1 as const, sourceLayerId: "ancestor", baseLayerId: "color-source", lineartLayerId: "older-line", role: "color" as const };
    const elements = createAutoColorPairFixture({ autoColorLayerPair: prior });
    expect(elements[0]).toMatchObject({ id: "color-source", hidden: true, autoColorLayerPair: prior });
    expect(elements[1]?.autoColorLayerPair).toEqual({ kind: "studio-auto-color-layer-pair", version: 1, sourceLayerId: "color-source", baseLayerId: "color-result-1", lineartLayerId: "color-result-2", role: "color" });
    expect(elements[2]?.autoColorLayerPair).toEqual({ ...elements[1]?.autoColorLayerPair, role: "lineart" });
    expect(elements[1]?.autoColorLayerPair).not.toBe(elements[2]?.autoColorLayerPair);
    expect(elements.slice(1).every(isStudioAutoColorLayerPairElement)).toBe(true);
  });
  it("구조화된 편집을 검사하고 호출자 객체와 저장 값을 분리한다", () => {
    const value = { ...pair() };
    const parsed = parseStudioWorkAssetStructuredEditValue("autoColorLayerPair", value);
    expect(parsed).toEqual(value); expect(parsed).not.toBe(value);
    value.sourceLayerId = "changed";
    expect(parsed).toMatchObject({ sourceLayerId: "color-source" });
    expect(StudioWorkAssetElementSchema.parse(wireElement()).autoColorLayerPair).toEqual(pair());
  });
  it.each([
    { version: 2 }, { kind: "other" }, { role: "source" }, { sourceLayerId: "color-result-1" },
    { lineartLayerId: "color-result-1" }, { baseLayerId: "" }, { baseLayerId: " " },
    { sourceLayerId: "x".repeat(161) }, { sourceLayerId: "bad\nidentifier" }, { extra: true },
  ])("부정확하거나 확장된 관계를 거절한다: %j", patch => {
    const value = { ...pair(), ...patch };
    expect(isStudioAutoColorLayerPair(value)).toBe(false);
    expect(() => parseStudioWorkAssetStructuredEditValue("autoColorLayerPair", value)).toThrow();
  });
  it("자기 ID와 역할 불일치, 이미지가 아닌 소재를 거절한다", () => {
    const valid = wireElement();
    for (const value of [{ ...valid, id: "copy" }, { ...valid, type: "vrm" }, { ...valid, autoColorLayerPair: { ...pair(), role: "lineart" } }]) {
      expect(StudioWorkAssetElementSchema.safeParse(value).success).toBe(false);
    }
  });
  it("길이 제한 밖의 새 ID는 문서를 일부 바꾸지 않고 거절한다", () => {
    const source = createAutoColorPairFixture()[0]!;
    const before = JSON.stringify(source);
    expect(buildStudioAutoColorLayerPairCommit({ elements: [source], source,
      output: { baseDataUrl: AUTO_COLOR_TEST_PNG, lineDataUrl: AUTO_COLOR_TEST_PNG, width: 1, height: 1 }, makeId: () => "x".repeat(161) })).toBeNull();
    expect(JSON.stringify(source)).toBe(before);
  });
  it("프로젝트 JSON·자동복구·과거 이미지에 선택 관계가 정확히 왕복한다", () => {
    const elements = createAutoColorPairFixture(), project = autoColorPairProject(elements);
    expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(project))).pagesList[0]?.elements).toEqual(elements);
    expect(parseStudioAutosave(serializeStudioAutosave({ ...project, savedAt: "2026-12-09T00:00:00.000Z" }))?.pagesList[0]?.elements).toEqual(elements);
    const legacy = elements.map(({ autoColorLayerPair: _pair, ...image }) => image);
    expect(parseStudioProjectFile(autoColorPairProject(legacy)).pagesList[0]?.elements).toEqual(legacy);
    const damaged = elements.map(element => element.id === "color-result-1" ? { ...element, id: "stale-copy" } : element);
    expect(() => serializeStudioProjectFile(autoColorPairProject(damaged))).toThrow("자동채색");
    expect(parseStudioAutosave(JSON.stringify(autoColorPairProject(damaged)))).toBeNull();
  });
  it("프로젝트 ZIP에서도 원본 PNG와 관계가 함께 복원된다", async () => {
    const elements = createAutoColorPairFixture();
    const built = await buildStudioProjectArchive({ project: autoColorPairProject(elements) }, { crc32ExecutionMode: "direct-headless" });
    const restored = await importStudioProjectArchive(built.blob);
    expect(parseStudioProjectFile(restored.project).pagesList[0]?.elements).toEqual(elements);
  });
});
