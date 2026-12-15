import { runStoryImagePool, storyImageParallelism } from "./story-image-pool";
import { describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { buildStoryAssetImageRequest, buildStoryCutImageRequest, storyImageFingerprint } from "./story-image-generation";
import { isStoryRasterDataUrl } from "./story-image-model";
import type { StoryCutImage } from "./story-beat-types";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const image: StoryCutImage = { dataUrl: png, width: 1, height: 1, model: "test", prompt: "test", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "test" };
function fixture() {
  const original = createPlotrDocumentFromTemplate("p", "rofan");
  return { ...original, assets: original.assets.map((asset) => ({ ...asset, referenceImageDataUrl: png })) };
}

describe("스토리 이미지 입력과 원본 검증", () => {
  it("내장 래스터만 받고 원격 주소·SVG·잘못된 시그니처를 거부한다", () => {
    expect(isStoryRasterDataUrl(png)).toBe(true);
    for (const source of ["https://example.com/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,YWJjZA==", png + "?query", "data:image/png;base64,iVBORw0KGgo"]) expect(isStoryRasterDataUrl(source)).toBe(false);
  });
  it("키 순서가 달라도 같은 입력 fingerprint를 만든다", () => {
    expect(storyImageFingerprint({ b: 2, a: { d: 4, c: 3 } })).toBe(storyImageFingerprint({ a: { c: 3, d: 4 }, b: 2 }));
  });
  it("인물·장소·소품·화풍 역할을 모두 보존한다", () => {
    const doc = fixture(); const cut = doc.cuts[0]; if (!cut) throw new Error("fixture");
    const assets = ["character", "location", "prop"].map((category, i) => ({ id: `a${i}`, name: category, category: category as "character" | "location" | "prop", visualNote: "details", costumeOrMaterial: "material", swatchOklch: "oklch(0.6 0.1 250)", referenceImageDataUrl: png }));
    const request = buildStoryCutImageRequest({ ...doc, assets, artStyle: { ...doc.artStyle, referenceImages: [png] }, cuts: [{ ...cut, referencedAssetIds: assets.map((asset) => asset.id) }] }, cut.id);
    expect(request.references.map((reference) => reference.role)).toEqual(["character", "location", "prop", "style"]);
  });
  it("원본 없는 편집·재화풍과 사라진 합성 참조는 유료 요청 전에 거부한다", () => {
    const doc = fixture(); const cut = doc.cuts[0]; if (!cut) throw new Error("fixture");
    expect(() => buildStoryCutImageRequest(doc, cut.id, { mode: "restyle" })).toThrow(/원본/);
    expect(() => buildStoryCutImageRequest(doc, cut.id, { mode: "edit", instruction: "change sky" })).toThrow(/원본/);
    expect(() => buildStoryCutImageRequest(doc, cut.id, { referenceCutIds: ["missing"] })).toThrow(/모든 참조/);
  });
  it("화풍 변경은 기존 원본을 구도 참조로 보내고 새 장면 지시를 제외한다", () => {
    const doc = fixture(); const cut = doc.cuts[0]; if (!cut) throw new Error("fixture");
    const request = buildStoryCutImageRequest({ ...doc, cuts: [{ ...cut, generatedImage: image, actionSummary: "SCENE_MUST_NOT_REPLACE_ORIGINAL" }] }, cut.id, { mode: "restyle" });
    expect(request.references[0]).toMatchObject({ role: "method", dataUrl: png });
    expect(request.prompt).toContain("Keep all identity, layout, poses");
    expect(request.prompt).not.toContain("SCENE_MUST_NOT_REPLACE_ORIGINAL");
  });
  it("화풍·카메라·조명·3D·참조 소재·프로젝트 수정이 fingerprint를 바꾼다", () => {
    const doc = fixture(); const cut = doc.cuts[0]; if (!cut) throw new Error("fixture");
    const original = buildStoryCutImageRequest(doc, cut.id).inputFingerprint;
    const changes = [
      { ...doc, projectId: "other" }, { ...doc, artStyle: { ...doc.artStyle, referenceImages: [png] } },
      { ...doc, cuts: doc.cuts.map((item) => item.id === cut.id ? { ...item, lightingMood: "rain" as const } : item) },
      { ...doc, cuts: doc.cuts.map((item) => item.id === cut.id ? { ...item, cameraShot: "different" } : item) },
      { ...doc, assets: doc.assets.map((asset) => cut.referencedAssetIds.includes(asset.id) ? { ...asset, costumeOrMaterial: "changed" } : asset) },
    ];
    for (const changed of changes) expect(buildStoryCutImageRequest(changed, cut.id).inputFingerprint).not.toBe(original);
    const a = doc.assets[0]; if (!a) throw new Error("fixture");
    expect(buildStoryAssetImageRequest(doc, a.id).references).toHaveLength(0);
  });
  it("합성은 선택한 컷의 순서와 실제 원본을 모두 전달한다", () => {
    const doc = fixture(); const cut = doc.cuts[0]; if (!cut) throw new Error("fixture");
    const request = buildStoryCutImageRequest({ ...doc, cuts: [{ ...cut, id: "target", referencedAssetIds: [] }, { ...cut, id: "source-a", generatedImage: image }, { ...cut, id: "source-b", generatedImage: image }] }, "target", { referenceCutIds: ["source-b", "source-a"] });
    expect(request.references.map((reference) => reference.referenceId)).toEqual(["source-source-b", "source-source-a"]);
  });
});

describe("기기 메모리에 따른 이미지 생성 대기열", () => {
  it("잘못된 값이나 지원하지 않는 기기는 기존 상한을 유지한다", () => {
    expect([undefined, null, -1, 0, NaN, "2"].map(storyImageParallelism)).toEqual([3, 3, 3, 3, 3, 3]);
  });

  it.each([[1, 1], [2, 1], [4, 2], [8, 3]] as const)("메모리 %i GiB에서 병렬 작업 수를 %i개로 제한하고 중지 뒤에는 다음 요청을 보내지 않는다", async (deviceMemory, expected) => {
    vi.stubGlobal("navigator", { deviceMemory });
    try {
      const started: number[] = [];
      const controller = new AbortController();
      const pending = runStoryImagePool([1, 2, 3, 4], async (id) => {
        started.push(id);
        await Promise.resolve();
      }, controller.signal);
      expect(started).toHaveLength(expected);
      controller.abort();
      await pending;
      expect(started).toHaveLength(expected);
      const complete: number[] = [];
      await runStoryImagePool([1, 2, 3, 4], async (id) => { complete.push(id); }, new AbortController().signal);
      expect(complete).toEqual([1, 2, 3, 4]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
