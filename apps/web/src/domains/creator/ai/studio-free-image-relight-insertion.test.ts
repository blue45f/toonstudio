import { describe, expect, it } from "vitest";

import { DEFAULT_NORMAL_LIGHTING } from "../shading/studio-normal-lighting";

import { planStudioFreeImageRelightInsertion } from "./studio-free-image-relight-insertion";

import type { El } from "../studio-element-model";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

type ImageLayer = Extract<El, { type: "image" }>;

const original: ImageLayer = { id: "art", type: "image", src: "data:image/png;base64,b3JpZ2luYWw=", x: 13, y: 17, width: 400, height: 300, rotation: 20, opacity: 0.7, flipped: true };
const provenance: StudioAiGeneratedAssetProvenance = { action: "edited", provider: "cloudflare", model: "model", transport: "server", createdAt: "2026-12-09T00:00:00.000Z", promptVersion: 1 };
const request = { groups: [], snapshot: original, id: "relit", src: "data:image/png;base64,cmVsaXQ=", name: "AI 조명 보정", provenance };

describe("AI 조명 결과의 단일 삽입 계획", () => {
  it("원본 src·변환을 그대로 두고 숨김 원본과 새 결과를 한 변경으로 만든다", () => {
    const elements = [Object.freeze(original)];
    const planned = planStudioFreeImageRelightInsertion({ ...request, elements });
    expect(planned.ok).toBe(true);
    if (!planned.ok) throw new Error(planned.reason);
    expect(planned.elements).toHaveLength(2);
    expect(planned.elements[0]).toEqual({ ...original, hidden: true });
    expect(planned.elements[1]).toMatchObject({ id: "relit", src: request.src, x: 13, y: 17, width: 400, height: 300, rotation: 20, opacity: 0.7, flipped: true, hidden: false, aiProvenance: provenance });
    expect(elements).toEqual([original]); expect(original).not.toHaveProperty("hidden");
  });

  it("같은 원본의 노멀 조명 출력만 숨기고 새 이미지에는 소유 관계를 복제하지 않는다", () => {
    const owner: ImageLayer = { ...original, normalLighting: { kind: "studio-normal-lighting", version: 1, settings: DEFAULT_NORMAL_LIGHTING, sourceLayerId: "source", normalLayerId: "normal", outputLayerIds: ["shadow", "light"], output: "layers" } };
    const source: ImageLayer = { ...original, id: "source", hidden: true, locked: true, normalLightingAttachment: { ownerId: "art", role: "source" } };
    const normal: ImageLayer = { ...source, id: "normal", normalLightingAttachment: { ownerId: "art", role: "normal" } };
    const shadow: ImageLayer = { ...original, id: "shadow", normalLightingAttachment: { ownerId: "art", role: "shadow" } };
    const light: ImageLayer = { ...original, id: "light", normalLightingAttachment: { ownerId: "art", role: "light" } };
    const other: ImageLayer = { ...original, id: "other" };
    const elements: El[] = [source, normal, owner, shadow, light, other];
    const planned = planStudioFreeImageRelightInsertion({ ...request, snapshot: owner, elements });
    if (!planned.ok) throw new Error(planned.reason);
    for (const id of ["art", "shadow", "light"]) expect(planned.elements.find((element) => element.id === id)?.hidden).toBe(true);
    expect(planned.elements.find((element) => element.id === "source")).toBe(source);
    expect(planned.elements.find((element) => element.id === "normal")).toBe(normal);
    expect(planned.elements.find((element) => element.id === "other")).toBe(other);
    expect(planned.elements.find((element) => element.id === "relit")).not.toHaveProperty("normalLighting");
    expect(planned.elements.find((element) => element.id === "relit")).not.toHaveProperty("normalLightingAttachment");
    expect(owner.hidden).toBeUndefined(); expect(shadow.hidden).toBeUndefined();
  });

  it.each([
    { ...original, locked: true }, { ...original, hidden: true }, { ...original, clipBelow: true }, { ...original, src: "changed" },
  ])("잠금·숨김·클리핑·원본 변경은 원고를 고치지 않는다", (current) => {
    expect(planStudioFreeImageRelightInsertion({ ...request, elements: [current] }).ok).toBe(false);
  });

  it("다른 소유자의 조명 출력이나 잠긴 출력은 숨기지 않는다", () => {
    const owner: ImageLayer = { ...original, normalLighting: { kind: "studio-normal-lighting", version: 1, settings: DEFAULT_NORMAL_LIGHTING, sourceLayerId: "source", normalLayerId: null, outputLayerIds: ["shadow", "light"], output: "layers" } };
    for (const output of [
      { ...original, id: "shadow", normalLightingAttachment: { ownerId: "other", role: "shadow" as const } },
      { ...original, id: "shadow", locked: true, normalLightingAttachment: { ownerId: "art", role: "shadow" as const } },
    ]) expect(planStudioFreeImageRelightInsertion({ ...request, snapshot: owner, elements: [owner, output] }).ok).toBe(false);
  });

  it("결과 id 충돌은 기존 레이어를 덮어쓰지 않는다", () => {
    expect(planStudioFreeImageRelightInsertion({ ...request, elements: [original, { ...original, id: "relit" }] })).toEqual({ ok: false, reason: "changed" });
  });
});
