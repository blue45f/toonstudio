// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { createStudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { resolveStudioBg3dMaterialMesh } from "./studio-bg3d-material-slots";
import { useStudioBg3dModelSurfaceMaterials } from "./useStudioBg3dModelSurfaceMaterials";
import type { StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";

const disposals: (() => void)[] = [];
afterEach(() => { cleanup(); for (const dispose of disposals.splice(0).reverse()) dispose(); });
describe("뷰포트 재질 준비·복원", () => {
  it("이미지 준비 전 ready를 내지 않고 실제 표면에 적용한 뒤 ready, 실패·unmount 시 원래 재질로 복원한다", async () => {
    const f = materialFixture(); disposals.push(f.dispose);
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(clone.dispose);
    const target = resolveStudioBg3dMaterialMesh(clone.root, [0, 0]); if (!target) throw new Error("clone 표면 없음");
    const before = target.material, instance = f.models[0]; if (!instance) throw new Error("모델 없음");
    const definition = { ...f.target.definition, settings: { ...f.target.definition.settings, colorMode: "replace", color: "#123456", colorStrength: 1 } } satisfies typeof f.target.definition;
    const ready: StudioBg3dMaterialRendering = { editing: { version: 1, definitions: [definition] }, sources: f.sources,
      attachmentHashes: new Map([[instance.modelId, f.attachmentA.hash]]), images: new Map(), status: "ready" };
    const view = renderHook(({ rendering }: { rendering: StudioBg3dMaterialRendering }) =>
      useStudioBg3dModelSurfaceMaterials({ clone, sourceRoot: f.a.root, instance, rendering }),
    { initialProps: { rendering: { ...ready, status: "pending" } } });
    expect(view.result.current).toBe("pending"); expect(target.material).toBe(before);
    view.rerender({ rendering: ready }); expect(view.result.current).toBe("ready");
    const material: THREE.Material | undefined = Array.isArray(target.material) ? target.material[0] : target.material;
    if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error("실제 적용한 PBR 재질 없음");
    expect(material.color.getHexString()).toBe("123456");
    view.rerender({ rendering: { ...ready, status: "failed" } });
    expect(view.result.current).toBe("failed"); expect(target.material).toBe(before);
    view.rerender({ rendering: ready }); expect(view.result.current).toBe("ready");
    view.unmount(); expect(target.material).toBe(before);
    expect(f.a.shared.color.getHexString()).toBe("884422");
  });
});
