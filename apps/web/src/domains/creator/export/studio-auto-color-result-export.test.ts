import { describe, expect, it, vi } from "vitest";
import { AUTO_COLOR_TEST_PNG, createAutoColorPairFixture } from "../fill/studio-auto-color-layer-pair-test-fixture";
import type { ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioPackageArchiveEntry } from "../studio-package-archive";
import { exportStudioAutoColorResultBundle } from "./studio-auto-color-result-export";
import { StudioImageLayerExportError } from "./studio-image-layer-export-contract";
import type { StudioImageLayerSourceLease } from "./studio-image-layer-raster";
import { renderStudioLightingSourcePng } from "./studio-lighting-result-pixels";

function page(elements: ImageEl[]): PageState { return { id: "page", canvasH: 900, elements, bg: "#fff", bgGrad: null }; }
function harness() {
  const releases: string[] = [];
  const bytes = Uint8Array.from(atob(AUTO_COLOR_TEST_PNG.split(",")[1]!), character => character.charCodeAt(0));
  const png = new Blob([bytes], { type: "image/png" });
  const acquireSource = vi.fn(async (layer: ImageEl): Promise<StudioImageLayerSourceLease> => ({ src: layer.src, blob: png, release: () => { releases.push(layer.id); } }));
  const renderSource = vi.fn((layer: ImageEl, lease: StudioImageLayerSourceLease, signal?: AbortSignal) =>
    renderStudioLightingSourcePng(layer, lease, signal, { loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement }));
  return { releases, png, acquireSource, renderSource,
    archive: vi.fn(async (_entries: readonly StudioPackageArchiveEntry[]) => new Blob(["zip"], { type: "application/zip" })) };
}
async function manifest(h: ReturnType<typeof harness>) {
  const body = h.archive.mock.calls[0]?.[0][0]?.data;
  if (!(body instanceof Blob)) throw new Error("manifest 없음");
  return JSON.parse(await body.text());
}

describe("저장한 자동채색 결과 세 장의 원본 PNG 출력", () => {
  it.each(["color-result-1", "color-result-2"])("%s 선택으로 같은 세 장을 내보내며 원본 바이트·투명도를 바꾸지 않는다", async selectedId => {
    const elements = createAutoColorPairFixture().map(element => ({ ...element, opacity: 0.25, locked: true, flipped: true }));
    const before = JSON.stringify(elements), h = harness();
    const result = await exportStudioAutoColorResultBundle({ kind: "autocolor", selectedId, page: page(elements), title: "채색" }, h);
    expect(result).toMatchObject({ totalCount: 3, exportedCount: 3, issues: [] });
    const entries = h.archive.mock.calls[0]?.[0] ?? [];
    expect(entries.map(entry => entry.path)).toEqual(["manifest.json", "images/source.png", "images/color.png", "images/lineart.png"]);
    for (const entry of entries.slice(1)) {
      expect(entry.data).toBe(h.png);
      expect(new Uint8Array(await (entry.data as Blob).arrayBuffer())).toEqual(new Uint8Array(await h.png.arrayBuffer()));
    }
    expect(await manifest(h)).toMatchObject({
      schema: "toonstudio.auto-color-layer-pair/v1", sourceLayerId: "color-source", baseLayerId: "color-result-1", lineartLayerId: "color-result-2",
      pixelMode: "source-rgba", opacityAndGeometry: "manifest-only", complete: true,
      entries: [expect.objectContaining({ role: "source", hidden: true, opacity: 0.25, geometry: expect.objectContaining({ flipped: true }) }), expect.anything(), expect.anything()],
    });
    expect(JSON.stringify(await manifest(h))).not.toContain("data:image");
    expect(h.releases).toEqual(["color-source", "color-result-1", "color-result-2"]);
    expect(JSON.stringify(elements)).toBe(before);
  });
  it.each(["missing-source", "missing-peer", "wrong-role", "wrong-tuple", "duplicate-id", "stale-copy"] as const)("%s 관계는 원본을 읽기 전에 거절한다", async kind => {
    let elements = createAutoColorPairFixture(); let selectedId = "color-result-1";
    if (kind === "missing-source") elements = elements.filter(element => element.id !== "color-source");
    if (kind === "missing-peer") elements = elements.filter(element => element.id !== "color-result-2");
    if (kind === "wrong-role") elements[2] = { ...elements[2]!, autoColorLayerPair: { ...elements[2]!.autoColorLayerPair!, role: "color" } };
    if (kind === "wrong-tuple") elements[2] = { ...elements[2]!, autoColorLayerPair: { ...elements[2]!.autoColorLayerPair!, sourceLayerId: "unrelated" } };
    if (kind === "duplicate-id") elements.push(elements[0]!);
    if (kind === "stale-copy") { elements.push({ ...elements[1]!, id: "copy" }); selectedId = "copy"; }
    const h = harness();
    await expect(exportStudioAutoColorResultBundle({ kind: "autocolor", selectedId, page: page(elements), title: "채색" }, h)).rejects.toThrow("연결");
    expect(h.acquireSource).not.toHaveBeenCalled(); expect(h.archive).not.toHaveBeenCalled();
  });
  it("읽지 못한 자산은 실패로 기록하고 부분 묶음을 명시한다", async () => {
    const h = harness();
    h.renderSource.mockRejectedValueOnce(new StudioImageLayerExportError("원본을 읽을 수 없어요."));
    const result = await exportStudioAutoColorResultBundle({ kind: "autocolor", selectedId: "color-result-1", page: page(createAutoColorPairFixture()), title: "채색" }, h);
    expect(result).toMatchObject({ totalCount: 3, exportedCount: 2, issues: [expect.objectContaining({ layerId: "color-source" })] });
    expect(result.fileName).toContain("부분출력");
    expect(await manifest(h)).toMatchObject({ complete: false, entries: [expect.objectContaining({ role: "source", status: "failed" }), expect.anything(), expect.anything()] });
    expect(h.releases).toHaveLength(3);
  });
  it("취소 또는 문서 교체는 현재 lease를 해제하고 다음 자산과 ZIP 생성을 중단한다", async () => {
    const h = harness(), controller = new AbortController();
    h.renderSource.mockImplementationOnce(async () => { controller.abort(); return h.png; });
    await expect(exportStudioAutoColorResultBundle({ kind: "autocolor", selectedId: "color-result-1", page: page(createAutoColorPairFixture()), title: "채색", signal: controller.signal }, h)).rejects.toMatchObject({ name: "AbortError" });
    expect(h.releases).toEqual(["color-source"]); expect(h.archive).not.toHaveBeenCalled();
    const second = harness(); let current = true;
    second.acquireSource.mockImplementationOnce(async layer => { current = false; return { src: layer.src, blob: second.png, release: () => { second.releases.push(layer.id); } }; });
    await expect(exportStudioAutoColorResultBundle({ kind: "autocolor", selectedId: "color-result-1", page: page(createAutoColorPairFixture()), title: "채색",
      assertCurrent: () => { if (!current) throw new Error("문서가 바뀌었어요."); } }, second)).rejects.toThrow("문서가 바뀌");
    expect(second.releases).toEqual(["color-source"]); expect(second.archive).not.toHaveBeenCalled();
  });
});
