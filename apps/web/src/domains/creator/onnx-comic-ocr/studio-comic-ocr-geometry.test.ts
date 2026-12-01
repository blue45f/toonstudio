import { describe, expect, it } from "vitest";

import { buildOcrImportDrafts, type OcrPageInput } from "../lettering/studio-dialogue-ocr-import";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../studio-layers";
import {
  buildStudioComicOcrPageInput,
  inspectStudioComicOcrSource,
  inspectStudioComicOcrSourceError,
  mapStudioComicOcrDraftBlocks,
  studioComicOcrDraftBlockId,
  studioComicOcrNaturalToPageBox,
  studioComicOcrReservedSourceCode,
  type StudioComicOcrPageSourceBlock,
  type StudioComicOcrSourceContext,
} from "./studio-comic-ocr-geometry";
import { STUDIO_COMIC_OCR_LIMITS } from "./studio-comic-ocr-types";

type ImageLayer = Extract<El, { type: "image" }>;

const BASE_IMAGE: ImageLayer = {
  id: "strip-1",
  type: "image",
  src: "data:image/png;base64,iVBORw0KGgo=",
  x: 100,
  y: 200,
  width: 400,
  height: 800,
  rotation: 0,
};

function image(overrides: Partial<ImageLayer> = {}): ImageLayer {
  return { ...BASE_IMAGE, ...overrides };
}

function context(overrides: Partial<StudioComicOcrSourceContext> = {}): StudioComicOcrSourceContext {
  return { purpose: "read", keepBackup: true, masterEditMode: false, groups: [], ...overrides };
}

const TEXT_ELEMENT: El = { id: "t1", type: "text", text: "대사", x: 0, y: 0, width: 100, fontSize: 24, fill: "#000000", rotation: 0 };

describe("만화 글자 인식 대상 검사", () => {
  it("평범한 그림은 읽기·지우기 모두 통과한다", () => {
    expect(inspectStudioComicOcrSource(image(), context())).toBeNull();
    expect(inspectStudioComicOcrSource(image(), context({ purpose: "erase" }))).toBeNull();
    // 한 바퀴 돌린 값과 부동소수 잔차는 회전이 없는 것으로 본다.
    for (const rotation of [360, -360, 720, 1e-9, 359.9999999999]) {
      expect(inspectStudioComicOcrSource(image({ rotation }), context())).toBeNull();
    }
    expect(inspectStudioComicOcrSource(image({ skewX: 0, skewY: 0 }), context())).toBeNull();
    // 꺼 둔 레이어 마스크는 보이는 픽셀을 자르지 않는다.
    expect(inspectStudioComicOcrSource(image({ maskSrc: "data:image/png;base64,AAAA", maskEnabled: false }), context())).toBeNull();
  });

  it("그림 레이어가 아니면 거절하고, 마스터 편집 중이면 무엇보다 먼저 알린다", () => {
    expect(inspectStudioComicOcrSource(null, context())).toBe("notImage");
    expect(inspectStudioComicOcrSource(undefined, context())).toBe("notImage");
    expect(inspectStudioComicOcrSource(TEXT_ELEMENT, context())).toBe("notImage");
    expect(inspectStudioComicOcrSource(TEXT_ELEMENT, context({ masterEditMode: true }))).toBe("masterEdit");
    expect(inspectStudioComicOcrSource(image(), context({ masterEditMode: true, purpose: "erase" }))).toBe("masterEdit");
  });

  it("요소나 소속 그룹이 숨겨지거나 잠겨 있으면 거절한다", () => {
    const groups: LayerGroup[] = [
      { id: "hidden-group", name: "숨김 그룹", hidden: true },
      { id: "locked-group", name: "잠금 그룹", locked: true },
    ];
    expect(inspectStudioComicOcrSource(image({ hidden: true }), context())).toBe("hidden");
    expect(inspectStudioComicOcrSource(image({ groupId: "hidden-group" }), context({ groups }))).toBe("hidden");
    expect(inspectStudioComicOcrSource(image({ locked: true }), context())).toBe("locked");
    expect(inspectStudioComicOcrSource(image({ groupId: "locked-group" }), context({ groups, purpose: "erase" }))).toBe("locked");
  });

  it("회전·기울임이 있으면 거절한다", () => {
    for (const rotation of [90, -45, 0.5, Number.NaN]) {
      expect(inspectStudioComicOcrSource(image({ rotation }), context())).toBe("rotated");
    }
    expect(inspectStudioComicOcrSource(image({ skewX: 12 }), context())).toBe("skewed");
    expect(inspectStudioComicOcrSource(image({ skewY: -3 }), context({ purpose: "erase" }))).toBe("skewed");
  });

  it("셀 애니메이션·GIF는 움직이는 그림으로 거절한다", () => {
    const frames = [{ id: "f1", src: BASE_IMAGE.src }];
    expect(inspectStudioComicOcrSource(image({ frames }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ frames: [] }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ frameFps: 12 }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ activeFrameId: "f1" }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ isAnimatedGif: true }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ src: "data:image/gif;base64,R0lGODlh" }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ src: "https://cdn.example.test/strip.GIF?v=2#top" }), context())).toBe("animated");
    expect(inspectStudioComicOcrSource(image({ src: "https://cdn.example.test/gif/strip.png" }), context())).toBeNull();
  });

  it("조정 레이어·3D 캡처·켜진 레이어 마스크는 거절한다", () => {
    expect(inspectStudioComicOcrSource(image({ adjustmentLayer: { version: 1, scope: "composite-below" } }), context()))
      .toBe("adjustment");
    expect(inspectStudioComicOcrSource(image({ bg3dLtBundleId: "lt-bundle-1" }), context())).toBe("capture3d");
    expect(inspectStudioComicOcrSource(image({ maskSrc: "data:image/png;base64,AAAA" }), context())).toBe("masked");
    expect(inspectStudioComicOcrSource(image({ maskSrc: "data:image/png;base64,AAAA", maskEnabled: true }), context()))
      .toBe("masked");
  });

  it("아래로 클리핑한 그림은 백업을 남기며 지울 때만 거절한다", () => {
    const clipped = image({ clipBelow: true });
    expect(inspectStudioComicOcrSource(clipped, context({ purpose: "erase", keepBackup: true }))).toBe("clipped");
    expect(inspectStudioComicOcrSource(clipped, context({ purpose: "erase", keepBackup: false }))).toBeNull();
    expect(inspectStudioComicOcrSource(clipped, context({ purpose: "read", keepBackup: true }))).toBeNull();
  });

  it("자연 크기를 알면 읽기·지우기 픽셀 상한과 읽을 수 없는 크기를 검사한다", () => {
    const readLimit = STUDIO_COMIC_OCR_LIMITS.readMaxPixels;
    const eraseLimit = STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels;
    expect(inspectStudioComicOcrSource(image(), context({ natural: { width: 4096, height: readLimit / 4096 } }))).toBeNull();
    expect(inspectStudioComicOcrSource(image(), context({ natural: { width: 4096, height: readLimit / 4096 + 1 } })))
      .toBe("tooLargeRead");
    expect(inspectStudioComicOcrSource(image(), context({ purpose: "erase", natural: { width: 4096, height: 4096 } })))
      .toBeNull();
    expect(inspectStudioComicOcrSource(image(), context({ purpose: "erase", natural: { width: 4096, height: 4097 } })))
      .toBe("tooLargeErase");
    // 읽기는 조각 단위라 지우기 상한을 넘는 그림도 읽을 수 있다.
    expect(inspectStudioComicOcrSource(image(), context({ natural: { width: 4096, height: 4097 } }))).toBeNull();
    expect(inspectStudioComicOcrSource(image(), context({ natural: { width: 0, height: 100 } }))).toBe("unreadable");
    expect(inspectStudioComicOcrSource(image({ src: " " }), context())).toBe("unreadable");
    expect(inspectStudioComicOcrSource(image({ width: 0 }), context())).toBe("unreadable");
    expect(inspectStudioComicOcrSource(image({ y: Number.POSITIVE_INFINITY }), context())).toBe("unreadable");
    expect(4096 * 4096).toBe(eraseLimit);
  });

  it("팀 문서의 공유 에셋 원본(work-asset://)은 읽기·지우기 모두 teamAsset으로 거절한다", () => {
    for (const purpose of ["read", "erase"] as const) {
      // 호스트 픽셀 도구와 같은 판정: 그림 자신의 에셋 원본.
      expect(inspectStudioComicOcrSource(image({ src: "work-asset://image/strip-1" }), context({ purpose }))).toBe("teamAsset");
      // 다른 그림의 에셋을 가리키는 사본, 형식이 어긋난 같은 이름공간도 그림 로더에 넘기지 않는다.
      expect(inspectStudioComicOcrSource(image({ src: "work-asset://image/other-strip" }), context({ purpose }))).toBe("teamAsset");
      expect(inspectStudioComicOcrSource(image({ src: " WORK-ASSET://image/%E0" }), context({ purpose }))).toBe("teamAsset");
    }
    expect(inspectStudioComicOcrSourceError(image({ src: "work-asset://image/strip-1" }), context())).toMatchObject({
      code: "teamAsset",
      detail: {},
    });
  });

  it("연결된 3D 패스 원본(studio-opfs-cas:·bg3d-lt-artifact:)은 읽기·지우기 모두 linked3d로 거절한다", () => {
    for (const purpose of ["read", "erase"] as const) {
      expect(inspectStudioComicOcrSource(image({ src: "studio-opfs-cas:sha256:" + "a".repeat(64) }), context({ purpose })))
        .toBe("linked3d");
      expect(inspectStudioComicOcrSource(image({ src: "bg3d-lt-artifact:bundle-1/line" }), context({ purpose }))).toBe("linked3d");
      expect(inspectStudioComicOcrSource(image({ src: "Studio-OPFS-CAS:broken" }), context({ purpose }))).toBe("linked3d");
    }
  });

  it("문서 이름공간 원본 거절은 다른 기하 사유 다음이다(먼저 풀 수 있는 사유부터 알린다)", () => {
    const team = { src: "work-asset://image/strip-1" };
    expect(inspectStudioComicOcrSource(image({ ...team, hidden: true }), context())).toBe("hidden");
    expect(inspectStudioComicOcrSource(image({ ...team, rotation: 15 }), context({ purpose: "erase" }))).toBe("rotated");
    expect(inspectStudioComicOcrSource(image(team), context({ purpose: "erase", natural: { width: 5000, height: 4000 } })))
      .toBe("tooLargeErase");
    expect(inspectStudioComicOcrSource(image(team), context({ natural: { width: 800, height: 1600 } }))).toBe("teamAsset");
  });

  it("studioComicOcrReservedSourceCode는 src 문자열만으로 문서 이름공간 원본을 가린다", () => {
    expect(studioComicOcrReservedSourceCode("work-asset://image/strip-1")).toBe("teamAsset");
    expect(studioComicOcrReservedSourceCode("  work-asset:")).toBe("teamAsset");
    expect(studioComicOcrReservedSourceCode("studio-opfs-cas:sha256:" + "b".repeat(64))).toBe("linked3d");
    expect(studioComicOcrReservedSourceCode("BG3D-LT-ARTIFACT:x")).toBe("linked3d");
    for (const src of ["data:image/png;base64,AAAA", "https://cdn.example.test/work-asset/strip.png", "blob:https://x/1", "", 42, null]) {
      expect(studioComicOcrReservedSourceCode(src)).toBeNull();
    }
  });

  it("거절 오류에는 크기 문구에 쓸 화소 수와 상한을 담는다", () => {
    const tooLarge = inspectStudioComicOcrSourceError(image(), context({ purpose: "erase", natural: { width: 5000, height: 4000 } }));
    expect(tooLarge).toMatchObject({ code: "tooLargeErase", detail: { pixels: 20_000_000, limit: 16_777_216 } });
    const rotated = inspectStudioComicOcrSourceError(image({ rotation: 30 }), context());
    expect(rotated).toMatchObject({ code: "rotated", detail: {} });
    expect(inspectStudioComicOcrSourceError(image(), context())).toBeNull();
  });
});

describe("자연 좌표 → 페이지 좌표", () => {
  const natural = { width: 800, height: 1600 };
  const box = { x1: 100, y1: 200, x2: 300, y2: 260 };

  it("요소 크기 / 자연 크기 축척으로 옮긴다", () => {
    expect(studioComicOcrNaturalToPageBox(box, image(), natural)).toEqual({ x: 150, y: 300, w: 100, h: 30 });
    expect(studioComicOcrNaturalToPageBox(box, image({ width: 800, height: 1600 }), natural))
      .toEqual({ x: 200, y: 400, w: 200, h: 60 });
  });

  it("좌우·상하 반전은 선택 마스크와 같은 W − u, H − v 규약을 따른다", () => {
    expect(studioComicOcrNaturalToPageBox(box, image({ flipped: true }), natural)).toEqual({ x: 350, y: 300, w: 100, h: 30 });
    expect(studioComicOcrNaturalToPageBox(box, image({ flippedY: true }), natural)).toEqual({ x: 150, y: 870, w: 100, h: 30 });
    expect(studioComicOcrNaturalToPageBox(box, image({ flipped: true, flippedY: true }), natural))
      .toEqual({ x: 350, y: 870, w: 100, h: 30 });
  });

  it("뒤바뀐 꼭짓점은 바로잡고 잘못된 크기는 RangeError로 거절한다", () => {
    expect(studioComicOcrNaturalToPageBox({ x1: 300, y1: 260, x2: 100, y2: 200 }, image(), natural))
      .toEqual({ x: 150, y: 300, w: 100, h: 30 });
    expect(() => studioComicOcrNaturalToPageBox(box, image(), { width: 0, height: 10 })).toThrow(RangeError);
    expect(() => studioComicOcrNaturalToPageBox(box, image({ width: 0 }), natural)).toThrow(RangeError);
    expect(() => studioComicOcrNaturalToPageBox(box, image({ x: Number.NaN }), natural)).toThrow(RangeError);
  });
});

describe("대사 OCR 가져오기 페이지 입력", () => {
  const natural = { width: 800, height: 1600 };
  const element = image();

  function block(overrides: Partial<StudioComicOcrPageSourceBlock> & Pick<StudioComicOcrPageSourceBlock, "order">) {
    return {
      kind: "free-text" as const,
      textBox: { x1: 100, y1: 200, x2: 300, y2: 260 },
      text: "대사",
      confidence: 0.9,
      ...overrides,
    };
  }

  const blocks = [
    block({ order: 1, text: "둘째 대사", confidence: 0.55, textBox: { x1: 400, y1: 900, x2: 700, y2: 980 } }),
    block({
      order: 0,
      kind: "bubble-text",
      text: "첫째 대사\n둘째 줄",
      textBox: { x1: 120, y1: 140, x2: 420, y2: 300 },
      container: { x1: 40, y1: 60, x2: 900, y2: 380 },
    }),
  ];

  it("패널은 그림 사각형이고, 블록은 읽기 순서와 결정적인 id로 나온다", () => {
    const input = buildStudioComicOcrPageInput({ pageId: "page-3", element, natural, blocks });
    expect(input.pageId).toBe("page-3");
    expect(input.panel).toEqual({ x: 100, y: 200, w: 400, h: 800 });
    expect(input.blocks.map((entry) => entry.id)).toEqual(["strip-1-ocr-1", "strip-1-ocr-2"]);
    expect(input.blocks[0]).toEqual({
      id: "strip-1-ocr-1",
      text: "첫째 대사\n둘째 줄",
      confidence: 0.9,
      kind: "bubble-text",
      box: { x: 160, y: 270, width: 150, height: 80 },
      // 그림 밖으로 나간 말풍선 상자(x2 = 900 > 800)는 패널 안으로 자른다.
      container: { x: 120, y: 230, width: 380, height: 160 },
    });
    expect(input.blocks[1]).toEqual({
      id: "strip-1-ocr-2",
      text: "둘째 대사",
      confidence: 0.55,
      kind: "free-text",
      box: { x: 300, y: 650, width: 150, height: 40 },
    });
    expect(buildStudioComicOcrPageInput({ pageId: "page-3", element, natural, blocks })).toEqual(input);
    expect(studioComicOcrDraftBlockId("strip-1", 2)).toBe("strip-1-ocr-2");
  });

  it("반전된 그림은 반전된 자리에 놓고, 넓이가 없어진 상자는 빼서 코어가 추정하게 한다", () => {
    const flipped = buildStudioComicOcrPageInput({ pageId: "p", element: image({ flipped: true }), natural, blocks });
    expect(flipped.blocks[1]?.box).toEqual({ x: 150, y: 650, width: 150, height: 40 });
    const outside = buildStudioComicOcrPageInput({
      pageId: "p",
      element,
      natural,
      blocks: [block({ order: 0, textBox: { x1: 900, y1: 10, x2: 950, y2: 40 } })],
    });
    expect(outside.blocks[0]).toEqual({ id: "strip-1-ocr-1", text: "대사", confidence: 0.9, kind: "free-text" });
  });

  it("코어 buildOcrImportDrafts에 그대로 넘겨 OCR 위치 초안이 된다", () => {
    const input = buildStudioComicOcrPageInput({ pageId: "page-3", element, natural, blocks });
    const coreInput: OcrPageInput = input;
    const { drafts, skippedEmpty } = buildOcrImportDrafts([coreInput]);
    expect(skippedEmpty).toBe(0);
    expect(drafts.map((draft) => [draft.id, draft.placementSource, draft.lowConfidence])).toEqual([
      ["strip-1-ocr-1", "ocr-box", false],
      ["strip-1-ocr-2", "ocr-box", true],
    ]);
    expect(drafts[0]?.placement).toMatchObject({ x: 160, y: 270, width: 150, height: 80, source: "ocr-box" });
  });

  it("초안 id로 자연 좌표 블록을 다시 찾는다", () => {
    const byDraft = mapStudioComicOcrDraftBlocks("strip-1", blocks);
    expect([...byDraft.keys()]).toEqual(["strip-1-ocr-1", "strip-1-ocr-2"]);
    expect(byDraft.get("strip-1-ocr-1")).toBe(blocks[1]);
    expect(byDraft.get("strip-1-ocr-2")).toBe(blocks[0]);
  });
});
