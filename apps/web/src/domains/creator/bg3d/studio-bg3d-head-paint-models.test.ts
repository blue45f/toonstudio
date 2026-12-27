import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { analyzeStudioBg3dGlbPaintabilityFromBytes } from "./studio-bg3d-glb-texture-paint";

import {
  STUDIO_BG3D_HEAD_MODEL_GAP_NOTE,
  STUDIO_BG3D_HEAD_PAINT_MODELS,
  STUDIO_BG3D_HEAD_PAINT_UNAVAILABLE_MODELS,
  isStudioBg3dHeadPaintModelId,
  listStudioBg3dHeadPaintModels,
  resolveStudioBg3dHeadPaintModel,
} from "./studio-bg3d-head-paint-models";

const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;

describe("머리·얼굴 그리기용 모델 목록", () => {
  it("그리기 가능한 모델은 전신 캐릭터와 머리 전용 모델이고 식별자가 겹치지 않는다", () => {
    const models = listStudioBg3dHeadPaintModels();
    expect(models[0]).toMatchObject({ id: "studio-head-bust-paintable", kind: "head" });
    expect(models.some((model) => model.kind === "character" && model.skinned)).toBe(true);
    expect(models.some((model) => model.assetUrl.startsWith("/models/varco3d/"))).toBe(false);
    expect(new Set(models.map((model) => model.id)).size).toBe(models.length);
    for (const model of models) {
      expect(["character", "head"]).toContain(model.kind);
      expect(model.paintable).toBe(true);
      expect(model.assetUrl).toMatch(/^\/(assets|models)\//);
      expect(model.assetUrl.endsWith(`/${model.fileName}`)).toBe(true);
      expect(model.fileName.endsWith(".glb")).toBe(true);
      expect(SHA256_PATTERN.test(model.sha256)).toBe(true);
      expect(model.labelKo.length).toBeGreaterThan(0);
      expect(model.noteKo).toContain("얼굴");
    }
  });

  it.each(STUDIO_BG3D_HEAD_PAINT_MODELS)("$id 원본의 해시와 실제 그리기 대상을 확인한다", (model) => {
    const bytes = readFileSync(resolve(import.meta.dirname, "../../../../public", model.assetUrl.slice(1)));
    expect(`sha256:${createHash("sha256").update(bytes).digest("hex")}`).toBe(model.sha256);
    const info = analyzeStudioBg3dGlbPaintabilityFromBytes(new Uint8Array(bytes));
    expect(info.status).toBe("paintable");
    expect(info.targets.some((target) => target.skinned === model.skinned)).toBe(true);
  });

  it("id로 찾고 없는 id는 null을 돌려준다", () => {
    const first = STUDIO_BG3D_HEAD_PAINT_MODELS[0]!;
    expect(resolveStudioBg3dHeadPaintModel(first.id)).toBe(first);
    expect(resolveStudioBg3dHeadPaintModel("없는-모델")).toBeNull();
    for (const id of ["varco-student-council-rigged", "varco-featured-character-pbr-a", "varco-featured-character-pbr-b"]) {
      expect(resolveStudioBg3dHeadPaintModel(id)).toBeNull();
    }
    expect(isStudioBg3dHeadPaintModelId(first.id)).toBe(true);
    expect(isStudioBg3dHeadPaintModelId("없는-모델")).toBe(false);
    expect(isStudioBg3dHeadPaintModelId(null)).toBe(false);
  });

  it("두상 모델은 그릴 수 없는 이유와 함께 따로 기록한다", () => {
    expect(STUDIO_BG3D_HEAD_PAINT_UNAVAILABLE_MODELS.length).toBeGreaterThan(0);
    const ids = new Set(STUDIO_BG3D_HEAD_PAINT_MODELS.map((model) => model.id));
    for (const model of STUDIO_BG3D_HEAD_PAINT_UNAVAILABLE_MODELS) {
      expect(ids.has(model.id)).toBe(false);
      expect(model.paintable).toBe(false);
      expect(model.reasonKo).toContain("텍스처");
      expect(SHA256_PATTERN.test(model.sha256)).toBe(true);
    }
  });

  it("머리 전용 모델 상황을 숨기지 않는다", () => {
    expect(STUDIO_BG3D_HEAD_MODEL_GAP_NOTE).toContain("머리만 따로 있는 그리기용 모델이 마련됐어요");
    expect(STUDIO_BG3D_HEAD_MODEL_GAP_NOTE).toContain("기본 색상 텍스처");
  });
});
