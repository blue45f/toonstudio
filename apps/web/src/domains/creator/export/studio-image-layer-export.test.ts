import { describe, expect, it, vi } from "vitest";
import type { PageState } from "../project/page-state";
import type { StudioPackageArchiveEntry } from "../studio-package-archive";
import { exportStudioImageLayerAssets } from "./studio-image-layer-export";
import { StudioImageLayerExportError, type StudioExportImageLayer } from "./studio-image-layer-export-contract";

function image(id: string, extra: Partial<StudioExportImageLayer> = {}): StudioExportImageLayer {
  return { id, type: "image", src: "data:image/png;base64,AAAA", x: 10, y: 20, width: 80, height: 50, rotation: 0, ...extra };
}
function page(elements: StudioExportImageLayer[]): PageState {
  return { id: "page-1", elements, canvasH: 500, bg: "#fff", bgGrad: null, groups: [{ id: "hidden-group", name: "숨김", hidden: true }] };
}
const png = () => new Blob(["png-pixels"], { type: "image/png" });
function harness() {
  const releases: string[] = [];
  const acquireSource = vi.fn(async (layer: StudioExportImageLayer) => ({ src: layer.src, release: () => { releases.push(layer.id); } }));
  const renderDocument = vi.fn(async () => png());
  const renderNative = vi.fn(async () => png());
  const archive = vi.fn(async (_entries: readonly StudioPackageArchiveEntry[]) => new Blob(["zip"], { type: "application/zip" }));
  return { releases, acquireSource, renderDocument, renderNative, archive };
}

describe("이미지 레이어 ZIP의 실제 자산·부분 실패 계약", () => {
  it("숨김과 숨김 그룹까지 문서 순서대로 출력하며 원고와 src를 바꾸지 않는다", async () => {
    const p = page([image("back", { hidden: true, name: "../원본" }), image("grouped", { groupId: "hidden-group", name: "../원본" }), image("front")]);
    const before = JSON.stringify(p); const h = harness();
    const result = await exportStudioImageLayerAssets({ kind: "layers", page: p, title: "원고" }, h);
    expect(result).toMatchObject({ exportedCount: 3, totalCount: 3, issues: [] });
    expect(h.acquireSource.mock.calls.map(call => call[0].id)).toEqual(["back", "grouped", "front"]);
    expect(h.releases).toEqual(["back", "grouped", "front"]);
    expect(JSON.stringify(p)).toBe(before);
    const entries = h.archive.mock.calls[0]?.[0];
    expect(entries?.map(entry => entry.path)).toEqual(["manifest.json", "layers/0001_..-원본.png", "layers/0002_..-원본.png", "layers/0003_이미지.png"]);
    const manifestBlob = entries?.[0]?.data;
    if (!(manifestBlob instanceof Blob)) throw new Error("manifest 없음");
    const manifest = JSON.parse(await manifestBlob.text());
    expect(manifest).toMatchObject({ width: 720, height: 500, totalCount: 3, failedCount: 0, ordering: "back-to-front" });
    expect(manifest.layers.map((layer: { hidden: boolean }) => layer.hidden)).toEqual([true, true, false]);
    expect(await manifestBlob.text()).not.toContain("data:image");
  });

  it("실제 성공 PNG만 묶고 실패는 파일과 구분한 manifest에 기록한다", async () => {
    const h = harness();
    h.renderDocument.mockRejectedValueOnce(new StudioImageLayerExportError("클리핑 확인 필요"));
    const result = await exportStudioImageLayerAssets({ kind: "layers", page: page([image("broken"), image("good")]), title: "원고" }, h);
    expect(result.fileName).toContain("부분출력");
    expect(result).toMatchObject({ exportedCount: 1, totalCount: 2, issues: [{ layerId: "broken", reason: "클리핑 확인 필요" }] });
    const entries = h.archive.mock.calls[0]?.[0] ?? [];
    expect(entries).toHaveLength(2);
    const manifestBlob = entries[0]?.data;
    if (!(manifestBlob instanceof Blob)) throw new Error("manifest 없음");
    const manifest = JSON.parse(await manifestBlob.text());
    expect(manifest.layers[0]).toMatchObject({ error: "클리핑 확인 필요" });
    expect(manifest.layers[0]).not.toHaveProperty("path");
    expect(h.releases).toEqual(["broken", "good"]);
  });

  it("디코드 후 취소는 다음 레이어와 ZIP 생성을 중단하고 자산을 해제한다", async () => {
    const h = harness(); const controller = new AbortController();
    h.renderDocument.mockImplementationOnce(async () => { controller.abort(); return png(); });
    await expect(exportStudioImageLayerAssets({ kind: "layers", page: page([image("one"), image("two")]), title: "원고", signal: controller.signal }, h)).rejects.toMatchObject({ name: "AbortError" });
    expect(h.renderDocument).toHaveBeenCalledTimes(1);
    expect(h.archive).not.toHaveBeenCalled();
    expect(h.releases).toEqual(["one"]);
  });

  it("정본 문서 전환 검사는 부분 실패로 숨기지 않고 전체 작업을 중단한다", async () => {
    const h = harness(); let changed = false;
    h.renderDocument.mockImplementationOnce(async () => { changed = true; return png(); });
    await expect(exportStudioImageLayerAssets({ kind: "layers", page: page([image("one")]), title: "원고", assertCurrent: () => { if (changed) throw new Error("문서가 바뀜"); } }, h)).rejects.toThrow("문서가 바뀜");
    expect(h.archive).not.toHaveBeenCalled(); expect(h.releases).toEqual(["one"]);
  });

  it("선택한 이미지 하나만 원본 PNG로 출력한다", async () => {
    const h = harness(); const p = page([image("first"), image("selected", { name: "선택 이미지" })]);
    const result = await exportStudioImageLayerAssets({ kind: "native", selectedId: "selected", page: p, title: "원고" }, h);
    expect(h.acquireSource.mock.calls[0]?.[0].id).toBe("selected");
    expect(h.renderNative).toHaveBeenCalledOnce();
    expect(h.renderDocument).not.toHaveBeenCalled(); expect(h.archive).not.toHaveBeenCalled();
    expect(result.fileName).toBe("선택 이미지-원본.png");
  });

  it("모든 자산이 실패하면 빈 ZIP이나 성공 결과를 만들지 않는다", async () => {
    const h = harness(); h.acquireSource.mockRejectedValue(new Error("https://private.invalid/?token=secret"));
    await expect(exportStudioImageLayerAssets({ kind: "layers", page: page([image("failed")]), title: "원고" }, h)).rejects.toThrow("원본 자산을 읽거나 PNG로 출력하지 못했어요");
    expect(h.archive).not.toHaveBeenCalled();
  });
});
