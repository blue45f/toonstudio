import { describe, expect, it, vi } from "vitest";

import {
  loadStudioBg3dHeadPaintModel,
  type StudioBg3dHeadPaintModelImporter,
} from "./studio-bg3d-head-paint-model-loader";
import {
  STUDIO_BG3D_HEAD_PAINT_MODELS,
  type StudioBg3dHeadPaintModel,
} from "./studio-bg3d-head-paint-models";

function model(): StudioBg3dHeadPaintModel {
  return STUDIO_BG3D_HEAD_PAINT_MODELS[0]!;
}

const RIGHTS = Object.freeze({ status: "unknown", commercialUse: false, attributionRequired: false });

describe("머리 모델 불러오기", () => {
  it("에셋 URL을 내려받아 GLB 파일로 가져오기에 넘긴다", async () => {
    const blob = new Blob([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], {
      type: "model/gltf-binary",
    });
    const fetchModel = vi.fn(async () => blob);
    const importModelFiles = vi.fn<StudioBg3dHeadPaintModelImporter>(async () => true);
    const result = await loadStudioBg3dHeadPaintModel(model(), {
      fetchModel,
      importModelFiles,
      rights: RIGHTS,
    });
    expect(result).toBe(true);
    expect(fetchModel).toHaveBeenCalledWith(model().assetUrl);
    expect(importModelFiles).toHaveBeenCalledTimes(1);
    const [files, rights] = importModelFiles.mock.calls[0]!;
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toBe(model().fileName);
    expect(files[0]!.type).toBe("model/gltf-binary");
    expect(rights).toBe(RIGHTS);
  });

  it("내려받기가 실패하면 가져오기를 부르지 않고 false를 돌려준다", async () => {
    const fetchModel = vi.fn(async () => {
      throw new Error("network down");
    });
    const importModelFiles = vi.fn<StudioBg3dHeadPaintModelImporter>(async () => true);
    const result = await loadStudioBg3dHeadPaintModel(model(), {
      fetchModel,
      importModelFiles,
      rights: RIGHTS,
    });
    expect(result).toBe(false);
    expect(importModelFiles).not.toHaveBeenCalled();
  });

  it("가져오기가 실패하면 false를 돌려준다", async () => {
    const fetchModel = vi.fn(async () => new Blob([]));
    const importModelFiles = vi.fn<StudioBg3dHeadPaintModelImporter>(async () => false);
    const result = await loadStudioBg3dHeadPaintModel(model(), {
      fetchModel,
      importModelFiles,
      rights: RIGHTS,
    });
    expect(result).toBe(false);
  });
});
