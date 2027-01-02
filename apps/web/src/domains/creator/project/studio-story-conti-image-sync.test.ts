import {
  emptyStudioStoryContiDocument,
  type StudioStoryContiDocument,
} from "@toonstudio/contracts/studio-story-conti-persistence";
import { describe, expect, it, vi } from "vitest";

import {
  externalizeStudioStoryContiDocument,
  hasInlineStudioStoryContiImage,
  hydrateStudioStoryContiDocument,
} from "./studio-story-conti-image-sync";

function pngDataUrl(seed: number): string {
  const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed];
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

function generated(dataUrl: string) {
  return {
    dataUrl,
    width: 100,
    height: 80,
    model: "test",
    prompt: "",
    createdAtIso: "2027-01-02T00:00:00.000Z",
    inputFingerprint: "fp",
  };
}

/** 이미지 자리 8곳을 모두 채운 문서. 첫 이미지는 두 자리에 중복된다. */
function documentWithAllImageSlots(): StudioStoryContiDocument {
  const document = emptyStudioStoryContiDocument("project-1");
  const shared = pngDataUrl(1);
  return {
    ...document,
    cuts: [{
      generatedImage: generated(shared),
      sourceImages: [generated(pngDataUrl(2))],
      contiSketchDataUrl: pngDataUrl(3),
    }] as unknown as StudioStoryContiDocument["cuts"],
    assets: [{
      referenceImageDataUrl: shared,
      generatedImage: generated(pngDataUrl(4)),
      originalVisualSnapshot: {
        visualNote: "",
        referenceImageDataUrl: pngDataUrl(5),
        costumeOrMaterial: "",
        savedAtIso: "2027-01-02T00:00:00.000Z",
      },
    }] as unknown as StudioStoryContiDocument["assets"],
    artStyle: { ...document.artStyle, referenceImages: [pngDataUrl(6)] },
    customStylePresets: [{
      ...document.artStyle,
      presetId: "custom",
      referenceImages: [pngDataUrl(7)],
    }],
    spatialBoard: {
      ...document.spatialBoard,
      nodes: [{
        id: "node-1",
        boardId: document.spatialBoard.rootBoardId,
        kind: "reference-image",
        titleKo: "",
        bodyKo: "",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        tags: [],
        imageDataUrl: pngDataUrl(8),
      }],
    },
  };
}

describe("콘티 이미지 동기화 경계 변환", () => {
  it("8곳을 참조로 바꾸고 중복 이미지는 후보 하나로 합친다", async () => {
    const source = documentWithAllImageSlots();
    const { document, images } =
      await externalizeStudioStoryContiDocument(source);
    expect(hasInlineStudioStoryContiImage(document)).toBe(false);
    // 자리 9개(중복 1개 포함), 서로 다른 이미지 8장.
    expect(images.size).toBe(8);
    expect(JSON.stringify(document)).not.toContain("data:image");
    const cut = document.cuts[0] as unknown as {
      generatedImage: { dataUrl: { kind: string; width?: number } };
    };
    expect(cut.generatedImage.dataUrl.kind).toBe(
      "toonstudio.conti-image-ref",
    );
    expect(cut.generatedImage.dataUrl.width).toBe(100);
    // 원본 기기 문서는 바뀌지 않는다.
    expect(hasInlineStudioStoryContiImage(source)).toBe(true);
  });

  it("외부화 뒤 수화하면 원래 문서로 돌아온다", async () => {
    const source = documentWithAllImageSlots();
    const { document, images } =
      await externalizeStudioStoryContiDocument(source);
    const fetchDataUrl = vi.fn(async (ref: { digest: string }) => {
      const candidate = images.get(ref.digest);
      if (!candidate) throw new Error("없는 이미지예요.");
      return candidate.dataUrl;
    });
    const hydrated = await hydrateStudioStoryContiDocument(
      document,
      fetchDataUrl,
    );
    expect(hydrated).toEqual(source);
    // 중복 참조는 한 번만 가져온다.
    expect(fetchDataUrl).toHaveBeenCalledTimes(8);
  });

  it("수화가 부분 실패하면 부분 문서를 돌려주지 않는다", async () => {
    const source = documentWithAllImageSlots();
    const { document, images } =
      await externalizeStudioStoryContiDocument(source);
    const digests = [...images.keys()];
    await expect(
      hydrateStudioStoryContiDocument(document, async (ref) => {
        if (ref.digest === digests[3]) throw new Error("네트워크 오류");
        return images.get(ref.digest)?.dataUrl as string;
      }),
    ).rejects.toThrow("네트워크 오류");
  });

  it("레거시 dataUrl은 수화에서 그대로 둔다", async () => {
    const source = documentWithAllImageSlots();
    const fetchDataUrl = vi.fn(async () => {
      throw new Error("불리면 안 돼요.");
    });
    await expect(
      hydrateStudioStoryContiDocument(source, fetchDataUrl),
    ).resolves.toEqual(source);
    expect(fetchDataUrl).not.toHaveBeenCalled();
  });
});
