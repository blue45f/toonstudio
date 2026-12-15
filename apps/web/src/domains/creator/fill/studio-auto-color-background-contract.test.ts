import { describe, expect, it, vi } from "vitest";
import {
  isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement,
} from "@toonstudio/contracts/studio-auto-color-layer-pair";
import { parseStudioWorkAssetStructuredEditValue, StudioWorkAssetElementSchema } from "@toonstudio/contracts/studio-work-asset-contract";
import { parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import { duplicatePageState, duplicateMirroredPage } from "../workspace/pages";
import { remapStudioAutoColorLayerPairCopies } from "../contracts/studio-auto-color-layer-pair-copy";
import { planStudioAutoColorResultBundle } from "../export/studio-auto-color-result-plan";
import { exportStudioAutoColorResultBundle } from "../export/studio-auto-color-result-export";
import type { StudioPackageArchiveEntry } from "../studio-package-archive";
import { AUTO_COLOR_TEST_PNG, autoColorPairProject, createAutoColorBackgroundFixture } from "./studio-auto-color-layer-pair-test-fixture";

function tuple() {
  const pair = createAutoColorBackgroundFixture().find(value => value.autoColorLayerPair?.role === "background")?.autoColorLayerPair;
  if (!pair || pair.version !== 2) throw new Error("배경 관계 없음");
  return pair;
}
describe("독립 배경을 가진 엄격한 저장 관계", () => {
  it("네 ID와 세 출력 역할을 검증하며 실제 hint IDs는 저장 관계에 넣지 않는다", () => {
    const elements = createAutoColorBackgroundFixture(), pair = tuple();
    expect(pair).toEqual({ kind: "studio-auto-color-layer-pair", version: 2, sourceLayerId: "color-source",
      baseLayerId: "color-result-1", lineartLayerId: "color-result-2", backgroundLayerId: "color-result-3", role: "background" });
    expect(elements.slice(1).every(isStudioAutoColorLayerPairElement)).toBe(true);
    expect(parseStudioWorkAssetStructuredEditValue("autoColorLayerPair", pair)).toEqual(pair);
    expect(StudioWorkAssetElementSchema.parse({ id: pair.backgroundLayerId, type: "image",
      x: 0, y: 0, width: 1, height: 1, rotation: 0, autoColorLayerPair: pair }).autoColorLayerPair).toEqual(pair);
  });
  it.each([
    { version: 1 }, { version: 3 }, { backgroundLayerId: undefined }, { backgroundLayerId: "" },
    { backgroundLayerId: "color-result-1" }, { sourceLayerId: "color-result-3" },
    { role: "source" }, { hintLayerIds: ["character-hint"] },
  ])("손상·버전 혼용·중복 관계 %j를 거절한다", patch => {
    const value = { ...tuple(), ...patch };
    expect(isStudioAutoColorLayerPair(value)).toBe(false);
    expect(() => parseStudioWorkAssetStructuredEditValue("autoColorLayerPair", value)).toThrow();
  });
  it("JSON·자동복구·프로젝트 ZIP에 실제 배경 PNG와 연결을 함께 왕복한다", async () => {
    const elements = createAutoColorBackgroundFixture(), project = autoColorPairProject(elements);
    expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(project))).pagesList[0]?.elements).toEqual(elements);
    expect(parseStudioAutosave(serializeStudioAutosave({ ...project, savedAt: "2026-12-09T00:00:00.000Z" }))?.pagesList[0]?.elements).toEqual(elements);
    const archive = await buildStudioProjectArchive({ project }, { crc32ExecutionMode: "direct-headless" });
    const restored = await importStudioProjectArchive(archive.blob);
    expect(parseStudioProjectFile(restored.project).pagesList[0]?.elements).toEqual(elements);
  });
  it.each(["page", "mirror"] as const)("%s 전체 복제에서 배경을 포함한 모든 ID를 바꾼다", mode => {
    const elements = createAutoColorBackgroundFixture(); let n = 0;
    const page = { id: "page", bg: "#fff", bgGrad: null, canvasH: 900, elements };
    const copied = mode === "page" ? duplicatePageState(page, () => "copy-" + ++n) : duplicateMirroredPage(page, () => "copy-" + ++n, 1000);
    const selected = copied.elements.find(value => value.autoColorLayerPair?.role === "background");
    const plan = planStudioAutoColorResultBundle(copied.elements, selected?.id);
    expect(plan.slots).toHaveLength(4);
    expect(plan.slots.map(slot => slot.layer.id)).toEqual(copied.elements.map(value => value.id));
    expect(plan.pair.version).toBe(2);
    expect(plan.slots.every(slot => !elements.some(original => original.id === slot.layer.id))).toBe(true);
  });
  it.each([0, 1, 2, 3])("원본/출력 %s 하나라도 빠진 복사에서는 남은 관계를 떼어낸다", missing => {
    const elements = createAutoColorBackgroundFixture().filter((_value, index) => index !== missing);
    const idMap = new Map(elements.map(value => [value.id, "copy-" + value.id]));
    const copied = elements.map(value => ({ ...value, id: "copy-" + value.id }));
    const result = remapStudioAutoColorLayerPairCopies(copied, idMap);
    expect(result.every(value => value.autoColorLayerPair === undefined)).toBe(true);
  });
  it("background 선택에서 네 원본 PNG와 버전별 manifest를 출력하며 hint 이미지는 추론하지 않는다", async () => {
    const elements = createAutoColorBackgroundFixture(), releases: string[] = [];
    const bytes = Uint8Array.from(atob(AUTO_COLOR_TEST_PNG.split(",")[1] ?? ""), character => character.charCodeAt(0));
    const png = new Blob([bytes], { type: "image/png" });
    const archive = vi.fn(async (_entries: readonly StudioPackageArchiveEntry[]) => new Blob(["zip"]));
    const result = await exportStudioAutoColorResultBundle({
      kind: "autocolor", title: "배경 분리", selectedId: "color-result-3",
      page: { id: "page", elements, bg: "#fff", bgGrad: null, canvasH: 900 },
    }, {
      acquireSource: async layer => ({ src: layer.src, blob: png, release: () => { releases.push(layer.id); } }),
      renderSource: async () => png, archive,
    });
    expect(result).toMatchObject({ totalCount: 4, exportedCount: 4, issues: [] });
    const entries = archive.mock.calls[0]?.[0];
    expect(entries?.map(entry => entry.path)).toEqual(["manifest.json", "images/source.png", "images/background.png", "images/color.png", "images/lineart.png"]);
    const manifest = entries?.[0]?.data;
    if (!(manifest instanceof Blob)) throw new Error("manifest 없음");
    expect(JSON.parse(await manifest.text())).toMatchObject({ schema: "toonstudio.auto-color-layer-pair/v2",
      backgroundLayerId: "color-result-3", totalCount: 4, complete: true });
    expect(releases).toHaveLength(4);
    expect(() => planStudioAutoColorResultBundle(elements.filter(value => value.id !== "color-result-3"), "color-result-1")).toThrow("연결");
  });
});
