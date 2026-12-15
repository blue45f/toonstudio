import { describe, expect, it, vi } from "vitest";
import { planStudioFreeLayerEditNewLayer } from "../ai/studio-free-image-layer-edit-plan";
import { DEFAULT_NORMAL_LIGHTING } from "../shading/studio-normal-lighting";
import { planStudioShadingCommit } from "../shading/studio-shading-layer-commit-plan";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioPackageArchiveEntry } from "../studio-package-archive";
import type { StudioExportImageLayer } from "./studio-image-layer-export-contract";
import { exportStudioLightingResultBundle } from "./studio-lighting-result-export";
import { planStudioLightingResultBundle } from "./studio-lighting-result-plan";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2u5xkAAAAASUVORK5CYII=";
function family(kind: "layers" | "bake" = "layers", normal = true): El[] {
  const target: StudioExportImageLayer = { id: "art", type: "image", src: PNG, x: 10, y: 20, width: 50, height: 60, rotation: 12 };
  const common = { targetId: target.id, expectedSrc: PNG, normalLighting: {
    settings: DEFAULT_NORMAL_LIGHTING, normalSrc: normal ? PNG : null, sourceSrc: PNG, expectedSource: null, expectedNormal: null,
  } };
  let sequence = 0;
  const result = planStudioShadingCommit([target], kind === "bake"
    ? { ...common, kind, bakedSrc: PNG, backupName: "원본" }
    : { ...common, kind, shadow: { dataUrl: PNG, blendMode: "multiply", name: "임의 이름 A" }, light: { dataUrl: PNG, name: "임의 이름 B" } },
  { masterEditMode: false, groups: [], newId: () => "result-" + ++sequence });
  if (!result.ok) throw new Error(result.reason);
  return result.elements;
}
function page(elements: El[]): PageState { return { id: "page", canvasH: 800, elements, bg: "#fff", bgGrad: null }; }
function changeRole(elements: El[], role: "source" | "normal" | "shadow" | "light", patch: Partial<StudioExportImageLayer>): El[] {
  return elements.map(element => element.type === "image" && element.normalLightingAttachment?.role === role ? { ...element, ...patch } : element);
}
function harness() {
  const releases: string[] = [];
  return {
    releases,
    acquireSource: vi.fn(async (layer: StudioExportImageLayer) => ({ src: layer.src, release: () => { releases.push(layer.id); } })),
    renderSource: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
    archive: vi.fn(async (_entries: readonly StudioPackageArchiveEntry[]) => new Blob(["zip"], { type: "application/zip" })),
  };
}

describe("저장된 조명 결과 참조의 묶음 출력", () => {
  it("조명 소유 레이어에서 파생한 새 그림은 기존 묶음의 출력을 소유하지 않는다", () => {
    const elements = family();
    const owner = elements.find(element => element.type === "image" && element.normalLighting);
    if (owner?.type !== "image") throw new Error("조명 소유 레이어 없음");
    const next = planStudioFreeLayerEditNewLayer({ elements, groups: [], targetId: owner.id, snapshot: owner,
      id: "derived", src: PNG, name: "새 이미지" });
    const added = next.find(element => element.id === "derived");
    expect(added).toBeDefined();
    expect(added).not.toHaveProperty("normalLighting");
    expect(planStudioLightingResultBundle(next, owner.id)).toEqual(planStudioLightingResultBundle(elements, owner.id));
  });
  it("정본 생성물의 역할을 사용하고 잠긴 숨김 원본·노멀맵도 포함한다", async () => {
    const elements = family(); const before = JSON.stringify(elements);
    const plan = planStudioLightingResultBundle(elements, "art");
    expect(plan.slots.map(slot => slot.role)).toEqual(["source", "color", "normal", "shadow", "light"]);
    expect(plan.slots.find(slot => slot.role === "normal")?.layer).toMatchObject({ hidden: true, locked: true });
    const h = harness();
    const result = await exportStudioLightingResultBundle({ kind: "lighting", selectedId: "art", page: page(elements), title: "원고" }, h);
    expect(result).toMatchObject({ exportedCount: 5, totalCount: 5, issues: [] });
    expect(h.archive.mock.calls[0]?.[0].map(entry => entry.path)).toEqual(["manifest.json", "images/source.png", "images/color.png", "images/normal.png", "images/shadow.png", "images/light.png"]);
    expect(h.releases).toHaveLength(5); expect(JSON.stringify(elements)).toBe(before);
  });

  it("노멀맵을 선택해도 ownerId를 따라 정확한 같은 묶음을 찾는다", () => {
    const elements = family("bake"); const direct = planStudioLightingResultBundle(elements, "art");
    const normal = direct.slots.find(slot => slot.role === "normal");
    expect(planStudioLightingResultBundle(elements, normal?.layerId).owner.id).toBe("art");
    expect(direct.slots.map(slot => slot.role)).toEqual(["source", "composite", "normal"]);
  });

  it.each(["owner", "role", "duplicate-id", "duplicate-output-role", "unregistered"] as const)("%s 불일치를 파일을 만들기 전에 거절한다", async kind => {
    let elements = family();
    if (kind === "owner") elements = changeRole(elements, "normal", { normalLightingAttachment: { ownerId: "other", role: "normal" } });
    if (kind === "role") elements = changeRole(elements, "normal", { normalLightingAttachment: { ownerId: "art", role: "source" } });
    if (kind === "duplicate-id") elements.push(elements[0]!);
    if (kind === "duplicate-output-role") elements = changeRole(elements, "light", { normalLightingAttachment: { ownerId: "art", role: "shadow" } });
    if (kind === "unregistered") {
      const source = planStudioLightingResultBundle(elements, "art").slots[0]?.layer;
      if (!source) throw new Error("원본 없음");
      elements.push({ ...source, id: "orphan" });
    }
    const h = harness();
    await expect(exportStudioLightingResultBundle({ kind: "lighting", selectedId: "art", page: page(elements), title: "원고" }, h)).rejects.toThrow("소유자·역할·참조 ID");
    expect(h.acquireSource).not.toHaveBeenCalled(); expect(h.archive).not.toHaveBeenCalled();
  });

  it("삭제된 노멀맵은 missing으로 기록하며 대체 PNG를 만들지 않는다", async () => {
    const elements = family().filter(element => element.type !== "image" || element.normalLightingAttachment?.role !== "normal");
    const h = harness();
    const result = await exportStudioLightingResultBundle({ kind: "lighting", selectedId: "art", page: page(elements), title: "원고" }, h);
    expect(result).toMatchObject({ exportedCount: 4, totalCount: 5 });
    const entries = h.archive.mock.calls[0]?.[0] ?? [];
    expect(entries.some(entry => entry.path === "images/normal.png")).toBe(false);
    const blob = entries[0]?.data;
    if (!(blob instanceof Blob)) throw new Error("manifest 없음");
    const manifest = JSON.parse(await blob.text());
    expect(manifest.complete).toBe(false);
    expect(manifest.entries.find((entry: { role: string }) => entry.role === "normal")).toMatchObject({ status: "missing" });
    expect(await blob.text()).not.toContain("data:image");
  });

  it("사용하지 않은 평면 노멀은 not-used이며 실패 파일로 세지 않는다", () => {
    const plan = planStudioLightingResultBundle(family("bake", false), "art");
    expect(plan.slots.find(slot => slot.role === "normal")).toEqual({ role: "normal", layerId: null, layer: null, status: "not-used" });
  });

  it("불투명도·변형은 manifest에 그대로 남기고 원본 객체를 바꾸지 않는다", async () => {
    const elements = changeRole(family(), "normal", { opacity: 0.2, flipped: true, clipBelow: true });
    const h = harness();
    await exportStudioLightingResultBundle({ kind: "lighting", selectedId: "art", page: page(elements), title: "원고" }, h);
    const blob = h.archive.mock.calls[0]?.[0][0]?.data;
    if (!(blob instanceof Blob)) throw new Error("manifest 없음");
    const manifest = JSON.parse(await blob.text());
    expect(manifest).toMatchObject({ pixelMode: "source-rgba", opacityAndGeometry: "manifest-only" });
    expect(manifest.entries.find((entry: { role: string }) => entry.role === "normal")).toMatchObject({ opacity: 0.2, clipBelow: true, geometry: { flipped: true }, pixelMode: "source-rgba" });
  });

  it("취소는 다음 자산과 ZIP 생성을 중단하고 현재 자산을 해제한다", async () => {
    const h = harness(); const controller = new AbortController();
    h.renderSource.mockImplementationOnce(async () => { controller.abort(); return new Blob(["png"], { type: "image/png" }); });
    await expect(exportStudioLightingResultBundle({ kind: "lighting", selectedId: "art", page: page(family()), title: "원고", signal: controller.signal }, h)).rejects.toMatchObject({ name: "AbortError" });
    expect(h.renderSource).toHaveBeenCalledOnce(); expect(h.releases).toHaveLength(1); expect(h.archive).not.toHaveBeenCalled();
  });
});
