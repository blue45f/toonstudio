import { describe, expect, it, vi } from "vitest";

import { parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";
import { applyStudioShadingCommit, planStudioShadingCommit } from "./studio-shading-layer-commit-plan";

import type { El, ImageEl } from "../studio-element-model";
import type { StudioNormalLightingCommitAttachment } from "./studio-normal-lighting-document";
import type { StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2u5xkAAAAASUVORK5CYII=";
const target: ImageEl = { id: "art", type: "image", src: PNG, x: 10, y: 15, width: 100, height: 100, rotation: 12 };
function ids() { let index = 0; return () => "new-" + ++index; }
function attachment(): StudioNormalLightingCommitAttachment {
  return { settings: DEFAULT_NORMAL_LIGHTING, normalSrc: PNG, sourceSrc: PNG, expectedSource: null, expectedNormal: null };
}
function request(kind: "layers" | "bake", normalLighting = attachment(), expectedSrc = PNG): StudioShadingCommitRequest {
  const base = { targetId: "art", expectedSrc, normalLighting };
  return kind === "layers"
    ? { ...base, kind, shadow: { dataUrl: PNG, blendMode: "multiply", name: "그림자" }, light: { dataUrl: PNG, name: "빛" } }
    : { ...base, kind, bakedSrc: PNG, backupName: "원본" };
}
function image(elements: readonly El[], id: string): ImageEl {
  const found = elements.find((element) => element.id === id);
  if (!found || found.type !== "image") throw new Error("missing image");
  return found;
}
function first(kind: "layers" | "bake") {
  const nextId = ids();
  const result = planStudioShadingCommit([target], request(kind), { masterEditMode: false, groups: [], newId: nextId });
  if (!result.ok) throw new Error(result.reason);
  return { elements: result.elements, nextId };
}
function restoredAttachment(elements: readonly El[]): StudioNormalLightingCommitAttachment {
  const saved = image(elements, "art").normalLighting;
  if (!saved || !saved.normalLayerId) throw new Error("missing metadata");
  const source = image(elements, saved.sourceLayerId), normal = image(elements, saved.normalLayerId);
  return { settings: saved.settings, normalSrc: normal.src, sourceSrc: source.src,
    expectedSource: { id: source.id, src: source.src }, expectedNormal: { id: normal.id, src: normal.src } };
}
function project(elements: readonly unknown[]) {
  return { version: 2 as const, title: "조명 복원", pagesList: [{ id: "page", elements: [...elements], bg: "#fff", bgGrad: null, canvasH: 900 }] };
}

describe("조명 원본·노멀·설정의 한 번 커밋과 복원", () => {
  it("설정과 숨긴 참조를 출력과 함께 한 번 커밋하며 원본·선택을 보존한다", () => {
    const commit = vi.fn<(next: El[]) => boolean>(() => true), setSelectedId = vi.fn();
    const outcome = applyStudioShadingCommit({ elements: [target], groups: [], masterEditMode: false, commit, setSelectedId }, request("bake"), ids());
    expect(outcome).toEqual({ ok: true, kind: "bake" });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(setSelectedId).toHaveBeenCalledWith("art");
    const next = commit.mock.calls[0]?.[0];
    if (!next) throw new Error("missing commit");
    const saved = image(next, "art").normalLighting;
    expect(saved?.settings).toEqual(DEFAULT_NORMAL_LIGHTING);
    expect(next.filter((element) => element.type === "image" && element.normalLightingAttachment?.role === "source")).toHaveLength(1);
    expect(next.filter((element) => element.type === "image" && element.normalLightingAttachment?.role === "normal")).toHaveLength(1);
    expect(next.filter((element) => element.hidden)).toHaveLength(3);
    expect(target).not.toHaveProperty("normalLighting");
  });
  it("재적용은 원본 참조를 유지하며 기존 분리 출력만 교체하고 한 번 되돌릴 수 있다", () => {
    const initial = first("layers");
    const before = JSON.stringify(initial.elements);
    const saved = image(initial.elements, "art").normalLighting;
    const plan = planStudioShadingCommit(initial.elements, request("bake", restoredAttachment(initial.elements)),
      { masterEditMode: false, groups: [], newId: initial.nextId });
    if (!plan.ok) throw new Error(plan.reason);
    expect(image(plan.elements, "art").normalLighting?.sourceLayerId).toBe(saved?.sourceLayerId);
    expect(plan.elements.some((element) => saved?.outputLayerIds.includes(element.id))).toBe(false);
    expect(image(plan.elements, "art").normalLighting?.outputLayerIds).toEqual([]);
    expect(JSON.stringify(initial.elements)).toBe(before);
  });
  it("원본·노멀 참조 변경과 target src 경합은 부분 반영 없이 거절한다", () => {
    const initial = first("bake"), restored = restoredAttachment(initial.elements);
    const changed = initial.elements.map((element) => element.id === restored.expectedSource?.id && element.type === "image" ? { ...element, src: "changed" } : element);
    const commit = vi.fn<(next: El[]) => boolean>(() => true);
    const outcome = applyStudioShadingCommit({ elements: changed, groups: [], masterEditMode: false, commit, setSelectedId: vi.fn() }, request("bake", restored), initial.nextId);
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect(commit).not.toHaveBeenCalled();
    expect(planStudioShadingCommit(initial.elements, request("bake", restored, "stale"), { masterEditMode: false, groups: [], newId: initial.nextId })).toEqual({ ok: false, reason: "changed" });
  });
  it("반투명 레이어·마스크·필터에서는 분리 출력 대신 합성만 허용한다", () => {
    for (const patch of [{ opacity: 0.5 }, { maskSrc: PNG }, { brightness: 0.3 }]) {
      expect(planStudioShadingCommit([{ ...target, ...patch }], request("layers"), { masterEditMode: false, groups: [], newId: ids() }).ok).toBe(false);
      expect(planStudioShadingCommit([{ ...target, ...patch }], request("bake"), { masterEditMode: false, groups: [], newId: ids() }).ok).toBe(true);
    }
  });
  it("프로젝트 JSON·자동복구에 설정과 image 참조가 그대로 왕복된다", () => {
    const { elements } = first("bake"), source = project(elements);
    const parsed = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(source)));
    expect(parsed.pagesList[0].elements).toEqual(elements);
    const recovered = parseStudioAutosave(serializeStudioAutosave({ ...source, savedAt: "2026-12-09T00:00:00.000Z" }));
    expect(recovered?.pagesList[0].elements).toEqual(elements);
    const damaged = elements.map((element) => element.id === "art" && element.type === "image"
      ? { ...element, normalLighting: { ...element.normalLighting, version: 99 } } : element);
    expect(() => serializeStudioProjectFile(project(damaged))).toThrow("노멀맵 조명");
    expect(parseStudioAutosave(JSON.stringify({ ...project(damaged), savedAt: "2026-12-09T00:00:00.000Z" }))).toBeNull();
  });
  it("자기완결 프로젝트 ZIP에서도 숨긴 정상 image 자산으로 원본·노멀을 보존한다", async () => {
    const { elements } = first("bake");
    const built = await buildStudioProjectArchive({ project: project(elements) }, { crc32ExecutionMode: "direct-headless" });
    const loaded = await importStudioProjectArchive(built.blob);
    const restored = parseStudioProjectFile(loaded.project);
    expect(restored.pagesList[0].elements).toEqual(elements);
  });
});

describe("조명 재적용의 기존 레이어 보호", () => {
  it("잠근 이전 출력은 지우거나 바꾸지 않는다", () => {
    const initial = first("layers"), saved = image(initial.elements, "art").normalLighting;
    if (!saved) throw new Error("missing settings");
    const elements = initial.elements.map((element) => element.id === saved.outputLayerIds[0] ? { ...element, locked: true } : element);
    const before = JSON.stringify(elements);
    const planned = planStudioShadingCommit(elements, request("bake", restoredAttachment(elements)), { masterEditMode: false, groups: [], newId: initial.nextId });
    expect(planned).toEqual({ ok: false, reason: "locked" });
    expect(JSON.stringify(elements)).toBe(before);
  });
  it("지울 출력을 기준으로 잘린 레이어가 있으면 거절하고, 대상을 기준으로 잘린 레이어는 막지 않는다", () => {
    const initial = first("layers"), outputs = image(initial.elements, "art").normalLighting?.outputLayerIds ?? [];
    const clipped: ImageEl = { ...target, id: "detail", clipBelow: true };
    const reapply = (after: string | undefined) => {
      const elements = [...initial.elements];
      elements.splice(elements.findIndex((element) => element.id === after) + 1, 0, clipped);
      return planStudioShadingCommit(elements, request("bake", restoredAttachment(elements)), { masterEditMode: false, groups: [], newId: ids() });
    };
    const [shadow, light] = outputs;
    // 빛 레이어는 클리핑하지 않으므로, 바로 위에 클리핑한 레이어의 기준이 된다.
    expect(reapply(light)).toEqual({ ok: false, reason: "changed" });
    // 그림자는 대상에 클리핑한 묶음의 한 장이다. 그 위의 레이어는 대상이 기준이라 그림자를 지워도 그대로 잘린다.
    expect(reapply(shadow).ok).toBe(true);
  });
  it("새 원본·노멀 참조 ID가 겹치면 부분 반영 없이 거절한다", () => {
    const names = ["shadow-output", "light-output", "source-ref", "source-ref"];
    const planned = planStudioShadingCommit([target], request("layers"), { masterEditMode: false, groups: [], newId: () => names.shift() ?? "extra-ref" });
    expect(planned).toEqual({ ok: false, reason: "changed" });
  });
  it("다른 그림이 소유한 참조 이미지에는 새 조명 레시피를 붙이지 않는다", () => {
    const source: ImageEl = { ...target, normalLightingAttachment: { ownerId: "other", role: "normal" } };
    const planned = planStudioShadingCommit([source], request("bake"), { masterEditMode: false, groups: [], newId: ids() });
    expect(planned).toEqual({ ok: false, reason: "changed" });
  });
});
