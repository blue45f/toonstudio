import { describe, expect, it } from "vitest";

import {
  CLIP_CANVAS_ID_COLUMN,
  CLIP_LAYER_COLUMNS,
  CLIP_LAYER_VECTOR_COLUMNS,
  CLIP_PASS_THROUGH_COMPOSITE,
  CLIP_ROW_ID_COLUMN,
  CLIP_TEXT_CELL_LIMIT,
  classifyClipLayer,
  clipCompositeModeId,
  clipCoverageGray,
  clipExpressionColorMode,
  clipNumberColumn,
  flattenClipLayerTree,
  projectClipLayerRow,
  readClipInteger,
  readClipNumber,
  readClipText,
  truncateClipText,
  type ClipLayerMarkers,
  type ClipLayerRow,
  type ClipLayerVectorManager,
  type ClipRowCells,
} from "../chunked-sqlite-layer-model";

import type { ClipSqliteValue } from "../chunked-sqlite-document-types";

const NO_MARKERS: ClipLayerMarkers = { text: false, fill: false, filter: false, model3d: false, imageMaterial: false, frameLine: false, vectorStroke: false, audio: false, selectionArea: false, voice: false };

function row(id: number, overrides: Partial<ClipLayerRow> = {}): ClipLayerRow {
  return {
    id,
    name: `l${id}`,
    layerType: 1,
    uuid: null,
    visibility: 1,
    opacity: 256,
    composite: 0,
    clip: 0,
    lock: 0,
    folder: 0,
    refer: 0,
    firstChild: 0,
    next: 0,
    offsetX: 0,
    offsetY: 0,
    renderOffsetX: 0,
    renderOffsetY: 0,
    maskOffsetX: 0,
    maskOffsetY: 0,
    maskRenderOffsetX: 0,
    maskRenderOffsetY: 0,
    renderMipmap: 0,
    maskMipmap: 0,
    drawColorEnabled: false,
    drawColor: null,
    drawSubColor: null,
    previewColor: null,
    drawToRenderType: null,
    markers: NO_MARKERS,
    vectorManager: null,
    effectsAttached: false,
    masksBeforeEffects: false,
    expressionColor: null,
    keyframeEnabled: false,
    original: { mipmap: 0, materialMipmap: 0, offsetX: 0, offsetY: 0, maskMipmap: 0, maskOffsetX: 0, maskOffsetY: 0 },
    animationFolder: false,
    rulerManager: 0,
    rulerRange: null,
    outputAttribute: 0,
    invalidColumns: [],
    visibilityMissing: false,
    ...overrides,
  };
}

function cellsOf(values: Record<string, ClipSqliteValue>): ClipRowCells {
  return (column) => (Object.hasOwn(values, column) ? values[column] : undefined);
}

describe("readClipInteger", () => {
  it("안전 정수만 받는다", () => {
    expect(readClipInteger(0)).toBe(0);
    expect(readClipInteger(-7)).toBe(-7);
    expect(readClipInteger(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expect(readClipInteger(Number.MAX_SAFE_INTEGER + 1)).toBeNull();
    expect(readClipInteger(1.5)).toBeNull();
    expect(readClipInteger(Number.NaN)).toBeNull();
    expect(readClipInteger(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("bigint는 안전 범위일 때만 수로 바꾼다", () => {
    expect(readClipInteger(BigInt(5))).toBe(5);
    expect(readClipInteger(-BigInt(5))).toBe(-5);
    expect(readClipInteger(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(readClipInteger(BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1))).toBeNull();
    expect(readClipInteger(-BigInt(Number.MAX_SAFE_INTEGER) - BigInt(1))).toBeNull();
  });

  it("문자열·BLOB·NULL·undefined는 null이다", () => {
    expect(readClipInteger("12")).toBeNull();
    expect(readClipInteger(Uint8Array.of(1))).toBeNull();
    expect(readClipInteger(null)).toBeNull();
    expect(readClipInteger(undefined)).toBeNull();
  });
});

describe("readClipNumber", () => {
  it("유한한 수만 받는다", () => {
    expect(readClipNumber(1.25)).toBe(1.25);
    expect(readClipNumber(-0.5)).toBe(-0.5);
    expect(readClipNumber(BigInt(3))).toBe(3);
    expect(readClipNumber(Number.NaN)).toBeNull();
    expect(readClipNumber(Number.POSITIVE_INFINITY)).toBeNull();
    expect(readClipNumber("1")).toBeNull();
    expect(readClipNumber(null)).toBeNull();
    expect(readClipNumber(undefined)).toBeNull();
    expect(readClipNumber(Uint8Array.of(1))).toBeNull();
  });
});

describe("truncateClipText", () => {
  it("앞의 n자로 자르고, 끝에 서로게이트 쌍의 앞 절반만 남으면 버린다(원래 글자열을 놓는 사본인지는 기능 시험으로 가릴 수 없어 측정으로 확인했다)", () => {
    expect(truncateClipText("abcdef", 3)).toBe("abc");
    expect(truncateClipText("ab😀c", 3)).toBe("ab");
    expect(truncateClipText("ab😀c", 4)).toBe("ab😀");
    expect(truncateClipText("가".repeat(20), 16)).toBe("가".repeat(16));
    expect(truncateClipText("", 3)).toBe("");
  });
});

describe("readClipText", () => {
  it("문자열과 UTF-8 BLOB를 읽고 그 밖은 null이다", () => {
    expect(readClipText("레이어 1", 100)).toBe("레이어 1");
    expect(readClipText(new TextEncoder().encode("한글 이름"), 100)).toBe("한글 이름");
    expect(readClipText(5, 100)).toBeNull();
    expect(readClipText(null, 100)).toBeNull();
    expect(readClipText(undefined, 100)).toBeNull();
  });

  it("최대 글자 수에서 자르고(경계 포함) 제어 문자는 손대지 않는다", () => {
    expect(readClipText("abcde", 5)).toBe("abcde");
    expect(readClipText("abcde", 4)).toBe("abcd");
    expect(readClipText("", 4)).toBe("");
    expect(readClipText("a\tb\nc\u0000d", 100)).toBe("a\tb\nc\u0000d");
  });

  it("자른 끝에 서로게이트 쌍의 앞 절반만 남으면 그 절반을 버린다", () => {
    const emoji = "😀"; // 코드 단위 2개
    expect(readClipText(`ab${emoji}`, 3)).toBe("ab");
    expect(readClipText(`ab${emoji}`, 4)).toBe(`ab${emoji}`);
    expect(readClipText(`${emoji}${emoji}`, 3)).toBe(emoji);
    // 이미 짝이 맞지 않는 끝은 자르지 않았으면 그대로 둔다.
    expect(readClipText("ab\ud83d", 3)).toBe("ab\ud83d");
  });

  it("BLOB는 앞쪽만 해석한다(글자 수 * 4바이트까지)", () => {
    const long = new TextEncoder().encode("가".repeat(1000));

    expect(readClipText(long, 10)).toBe("가".repeat(10));
  });

  it("BLOB의 앞부분만 해석해도 결과는 전체를 해석해 자른 것과 같다(UTF-8 한 글자 최대 4바이트가 경계에 걸리는 경우 포함)", () => {
    const encoder = new TextEncoder();
    const reference = (text: string, max: number): string => {
      if (text.length <= max) return text;
      const clipped = text.slice(0, max);
      return /[\ud800-\udbff]$/u.test(clipped) ? clipped.slice(0, -1) : clipped;
    };
    const emoji = "😀";
    const samples = ["", "a", "abc", "가나다라", `${emoji}abc`, `a${emoji}b${emoji}`, emoji.repeat(3), "가".repeat(20), `${emoji}가a`.repeat(5)];
    for (const text of samples) {
      for (let max = 1; max <= 12; max += 1) {
        expect(readClipText(encoder.encode(text), max), `${JSON.stringify(text)} / 최대 ${max}`).toBe(reference(text, max));
      }
    }
  });
});

describe("clipCompositeModeId", () => {
  it("표의 29개 값을 ID로, 나머지는 null로 돌려준다", () => {
    const known = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 30, 36];
    const ids = known.map((raw) => clipCompositeModeId(raw));
    expect(ids.every((id) => typeof id === "string")).toBe(true);
    expect(new Set(ids).size).toBe(29);
    for (const raw of [-1, 27, 28, 29, 31, 32, 33, 34, 35, 37, 100, 0.5, Number.NaN]) expect(clipCompositeModeId(raw)).toBeNull();
    expect(CLIP_PASS_THROUGH_COMPOSITE).toBe(30);
    expect(clipCompositeModeId(CLIP_PASS_THROUGH_COMPOSITE)).toBe("pass-through");
  });
});

describe("CLIP_LAYER_COLUMNS", () => {
  it("큰 BLOB 열은 길이만 묻고 나머지는 값을 읽는다", () => {
    const modes = new Map(CLIP_LAYER_COLUMNS.map((column) => [column.name, column.mode ?? "value"]));

    expect(modes.get("TextLayerString")).toBe("length");
    expect(modes.get("GradationFillInfo")).toBe("length");
    expect(modes.get("FilterLayerInfo")).toBe("length");
    // 벡터 관리자 표지와 연결 열은 레이어 속성과 같은 행에서 값을 읽고(정수 열이라 수만 받는다), 옛 BLOB 목록 열은 길이만 묻는다(30차 개정).
    expect(CLIP_LAYER_COLUMNS.filter((column) => column.name.startsWith("VectorNormal"))).toEqual([
      clipNumberColumn("VectorNormalType"),
      clipNumberColumn("VectorNormalStrokeIndex"),
      clipNumberColumn("VectorNormalFillIndex"),
      clipNumberColumn("VectorNormalBalloonIndex"),
      { name: "VectorNormalStroke", mode: "length" },
      { name: "VectorNormalFill", mode: "length" },
      { name: "VectorNormalBalloon", mode: "length" },
    ]);
    expect(CLIP_LAYER_COLUMNS.filter((column) => column.name.startsWith("VectorNormal"))).toEqual(CLIP_LAYER_VECTOR_COLUMNS);
    expect(modes.get("MainId")).toBe("value");
    expect(modes.get("LayerName")).toBe("value");
    expect(modes.get("FirstLayerObject")).toBe("value");
    expect(CLIP_LAYER_COLUMNS).toHaveLength(73);
    expect(new Set(CLIP_LAYER_COLUMNS.map((column) => column.name)).size).toBe(73);
    expect(modes.get("VoiceSpeakParam")).toBe("length");
    expect(modes.get("DrawToRenderOffscreenType")).toBe("value");
    expect(Object.isFrozen(CLIP_LAYER_COLUMNS)).toBe(true);
  });

  it("ResizableImageInfo는 BLOB 열이라 내용을 옮기지 않고 길이만 묻는다", () => {
    expect(CLIP_LAYER_COLUMNS.find((column) => column.name === "ResizableImageInfo")).toEqual({ name: "ResizableImageInfo", mode: "length" });
    expect(CLIP_LAYER_COLUMNS.find((column) => column.name === "ComicFrameLineMipmap")).toEqual(clipNumberColumn("ComicFrameLineMipmap"));
  });

  it("이름·UUID 열은 TEXT도 BLOB과 같은 4,096바이트까지, 그 밖의 값 열은 정수라 수만 받도록 요청한다", () => {
    expect(CLIP_TEXT_CELL_LIMIT).toBe(4096);
    expect(CLIP_LAYER_COLUMNS.filter((column) => column.name === "LayerName" || column.name === "LayerUuid")).toEqual([
      { name: "LayerName", limit: 4096, textLimit: 1024 },
      { name: "LayerUuid", limit: 4096, textLimit: 1024 },
    ]);
    // 정수 열은 수가 그대로 오고, 잘못 든 BLOB은 16바이트만, TEXT는 빈 글자로 온다(수만 읽으므로 결과는 같다).
    expect(clipNumberColumn("X")).toEqual({ name: "X", limit: 16, textLimit: 0 });
    const values = CLIP_LAYER_COLUMNS.filter((column) => column.mode === undefined && column.name !== "LayerName" && column.name !== "LayerUuid");
    expect(values).toHaveLength(63);
    expect(values.every((column) => column.limit === 16 && column.textLimit === 0)).toBe(true);
    expect(CLIP_ROW_ID_COLUMN).toEqual({ name: "_PW_ID", limit: 16, textLimit: 0 });
    // 캔버스 셀은 칸을 다시 읽을 때 그대로 견주므로 TEXT도 받는다.
    expect(CLIP_CANVAS_ID_COLUMN).toEqual({ name: "CanvasId", limit: 16 });
  });
});

describe("projectClipLayerRow", () => {
  it("값이 없으면 기본값을 쓴다: 표시 1, 불투명도 256, 나머지 0", () => {
    const projected = projectClipLayerRow(cellsOf({ MainId: 7 }), 100)!;

    expect(projected).toMatchObject({
      id: 7, name: "", layerType: 0, uuid: null, visibility: 1, opacity: 256, composite: 0, clip: 0, lock: 0, folder: 0, firstChild: 0, next: 0,
      offsetX: 0, offsetY: 0, renderOffsetX: 0, renderOffsetY: 0, maskOffsetX: 0, maskOffsetY: 0, maskRenderOffsetX: 0, maskRenderOffsetY: 0,
      renderMipmap: 0, maskMipmap: 0, drawColorEnabled: false, drawColor: null, drawSubColor: null, previewColor: null, drawToRenderType: null,
    });
    expect(projected.markers).toEqual(NO_MARKERS);
  });

  it("MainId가 양의 정수가 아니면 null이다", () => {
    for (const bad of [0, -1, 1.5, null, "3", Uint8Array.of(1)]) expect(projectClipLayerRow(cellsOf({ MainId: bad }), 100)).toBeNull();
    expect(projectClipLayerRow(cellsOf({}), 100)).toBeNull();
    expect(projectClipLayerRow(cellsOf({ MainId: BigInt(9) }), 100)!.id).toBe(9);
  });

  it("각 열을 대응하는 필드로 옮긴다(열마다 다른 값을 써서 바뀐 짝을 잡는다)", () => {
    const values: Record<string, ClipSqliteValue> = {
      MainId: 11, LayerName: "이름", LayerType: 3, LayerUuid: "uuid-x", LayerVisibility: 5, LayerOpacity: 77, LayerComposite: 14, LayerClip: 1, LayerLock: 6,
      LayerFolder: 17, LayerFirstChildIndex: 21, LayerNextIndex: 22, LayerOffsetX: 31, LayerOffsetY: 32, LayerRenderOffscrOffsetX: 33, LayerRenderOffscrOffsetY: 34,
      LayerMaskOffsetX: 35, LayerMaskOffsetY: 36, LayerMaskOffscrOffsetX: 37, LayerMaskOffscrOffsetY: 38, LayerRenderMipmap: 41, LayerLayerMaskMipmap: 42,
      DrawColorEnable: 2, DrawToRenderOffscreenType: 51,
    };
    const projected = projectClipLayerRow(cellsOf(values), 100)!;

    expect(projected).toMatchObject({
      id: 11, name: "이름", layerType: 3, uuid: "uuid-x", visibility: 5, opacity: 77, composite: 14, clip: 1, lock: 6, folder: 17, firstChild: 21, next: 22,
      offsetX: 31, offsetY: 32, renderOffsetX: 33, renderOffsetY: 34, maskOffsetX: 35, maskOffsetY: 36, maskRenderOffsetX: 37, maskRenderOffsetY: 38,
      renderMipmap: 41, maskMipmap: 42, drawColorEnabled: true, drawToRenderType: 51,
    });
  });

  it("형식이 다른 값은 기본값을 쓴다", () => {
    const projected = projectClipLayerRow(cellsOf({ MainId: 2, LayerOpacity: "x", LayerVisibility: 2.5, LayerType: null, LayerName: 5, DrawToRenderOffscreenType: "61" }), 100)!;

    expect(projected).toMatchObject({ opacity: 256, visibility: 1, layerType: 0, name: "", drawToRenderType: null });
  });

  it("레이어 색은 32비트 값의 상위 8비트이고 세 채널이 모두 있어야 한다", () => {
    const color = (r: ClipSqliteValue, g: ClipSqliteValue, b: ClipSqliteValue) =>
      projectClipLayerRow(cellsOf({ MainId: 1, DrawColorMainRed: r, DrawColorMainGreen: g, DrawColorMainBlue: b }), 100)!.drawColor;

    expect(color(4294967295, 4294967295, 4294967295)).toEqual({ r: 255, g: 255, b: 255 });
    expect(color(0, 0, 0)).toEqual({ r: 0, g: 0, b: 0 });
    expect(color(0x80000000, 0x01000000, 0x00ffffff)).toEqual({ r: 128, g: 1, b: 0 });
    expect(color(0x7f000000, 0xfe000000, 0x0a000000)).toEqual({ r: 127, g: 254, b: 10 });
    expect(color(BigInt(5) * BigInt(0x1000000), 6, 7)).toEqual({ r: 5, g: 0, b: 0 });
    expect(color(null, 0, 0)).toBeNull();
    expect(color(0, null, 0)).toBeNull();
    expect(color(0, 0, null)).toBeNull();
    expect(color(-1, 0, 0)).toBeNull();
    expect(color(0, -1, 0)).toBeNull();
    expect(color(0, 0, -1)).toBeNull();
    expect(color("1", 0, 0)).toBeNull();
  });

  it("레이어 컬러의 보조 색도 주 색처럼 읽는다", () => {
    const row = projectClipLayerRow(cellsOf({ MainId: 1, DrawColorMainRed: 0x01000000, DrawColorMainGreen: 0x02000000, DrawColorMainBlue: 0x03000000, DrawColorSubRed: 0x04000000, DrawColorSubGreen: 0x05000000, DrawColorSubBlue: 0x06000000 }), 100)!;

    expect(row).toMatchObject({ drawColor: { r: 1, g: 2, b: 3 }, drawSubColor: { r: 4, g: 5, b: 6 } });
    expect(projectClipLayerRow(cellsOf({ MainId: 1, DrawColorSubRed: 0x04000000, DrawColorSubGreen: null, DrawColorSubBlue: 0 }), 100)!.drawSubColor).toBeNull();
  });

  describe("표현색 미리보기", () => {
    const stored: Record<string, ClipSqliteValue> = {
      MainId: 1, UsePreviewColorType: 1, PreviewColorTypeIndex: 2, PreviewColorTypeBlackChecked: 1, PreviewColorTypeWhiteChecked: 0, PreviewColorTypeColorToAlpha: 1,
      PreviewColorTypeApplyOpacity: 0, PreviewColorTypeThresholdImage: 0x13131313, PreviewColorTypeThresholdAlpha: 0x80000000,
    };
    const preview = (overrides: Record<string, ClipSqliteValue> = {}) => projectClipLayerRow(cellsOf({ ...stored, ...overrides }), 100)!.previewColor;

    it("기준값은 32비트 값의 맨 위 바이트이고 0이면 1이다", () => {
      expect(preview()).toEqual({ mode: "monochrome", black: true, white: false, colorToAlpha: true, applyOpacity: false, imageThreshold: 19, alphaThreshold: 128 });
      expect(preview({ PreviewColorTypeIndex: 1, PreviewColorTypeThresholdImage: 0x00ffffff, PreviewColorTypeThresholdAlpha: 0, PreviewColorTypeApplyOpacity: 1, PreviewColorTypeWhiteChecked: 3 })).toEqual({
        mode: "gray", black: true, white: true, colorToAlpha: true, applyOpacity: true, imageThreshold: 1, alphaThreshold: 1,
      });
      expect(preview({ PreviewColorTypeColorToAlpha: null })).toMatchObject({ colorToAlpha: false });
    });

    it("꺼져 있거나 폴더이거나 회색·흑백이 아니면 없다", () => {
      expect(preview({ UsePreviewColorType: 0 })).toBeNull();
      expect(preview({ UsePreviewColorType: null })).toBeNull();
      expect(preview({ LayerFolder: 1 })).toBeNull();
      expect(preview({ LayerFolder: 16 })).not.toBeNull();
      for (const index of [-1, 0, 3, null]) expect(preview({ PreviewColorTypeIndex: index })).toBeNull();
    });

    it.each(["BlackChecked", "WhiteChecked", "ApplyOpacity", "ThresholdImage", "ThresholdAlpha"])("PreviewColorType%s 열이 비었으면 없다", (name) => {
      expect(preview({ [`PreviewColorType${name}`]: null })).toBeNull();
    });
  });

  it("종류 표지: 길이·정수가 0보다 클 때만 있다고 보고, 획 연결 열만은 NULL이 아니면(0이어도) 있다고 본다", () => {
    const markers = (values: Record<string, ClipSqliteValue>) => projectClipLayerRow(cellsOf({ MainId: 1, ...values }), 100)!.markers;

    expect(markers({ TextLayerString: 12, GradationFillInfo: 1, FilterLayerInfo: 9, FirstLayerObject: 4, ResizableImageInfo: 8, ComicFrameLineMipmap: 3, VectorNormalStrokeIndex: 1 })).toEqual({
      ...NO_MARKERS, text: true, fill: true, filter: true, model3d: true, imageMaterial: true, frameLine: true, vectorStroke: true,
    });
    expect(markers({ TextLayerString: 0, GradationFillInfo: null, FilterLayerInfo: -3, FirstLayerObject: 0, ResizableImageInfo: null, ComicFrameLineMipmap: 0, VectorNormalStrokeIndex: null })).toEqual(NO_MARKERS);
    // 벡터 획 표지는 연결 열이 NULL이 아니면 있다고 본다(값과 형식은 보지 않는다). 열이 없어도 없다고 본다.
    expect([0, 21, BigInt(21), "x", Uint8Array.of(1)].map((value) => markers({ VectorNormalStrokeIndex: value }).vectorStroke)).toEqual([true, true, true, true, true]);
    expect(markers({}).vectorStroke).toBe(false);
  });

  describe("벡터 관리자(30차 개정)", () => {
    const NO_LISTS = { stroke: null, fill: null, balloon: null };
    const INDEX_COLUMNS = ["VectorNormalStrokeIndex", "VectorNormalFillIndex", "VectorNormalBalloonIndex"];
    const STORED_COLUMNS = ["VectorNormalStroke", "VectorNormalFill", "VectorNormalBalloon"];
    const managerOf = (values: Record<string, ClipSqliteValue>) => projectClipLayerRow(cellsOf({ MainId: 1, ...values }), 100)!.vectorManager;

    it("VectorNormalType이 NULL이거나 열이 없으면 연결 열과 옛 열에 값이 있어도 없다", () => {
      const lists = { VectorNormalStrokeIndex: 21, VectorNormalFill: 40 };
      expect([managerOf(lists), managerOf({ ...lists, VectorNormalType: null }), managerOf({})]).toEqual([null, null, null]);
      // 값은 보지 않는다. 정수가 아니어도 NULL이 아니면 있다.
      for (const type of [0, 2, -5, "x", 1.5, Uint8Array.of(1)]) expect(managerOf({ ...lists, VectorNormalType: type })).not.toBeNull();
    });

    it("연결 열과 옛 열이 모두 NULL이면 없고, 여섯 가운데 하나라도 NULL이 아니면 있다(0이나 빈 BLOB이어도)", () => {
      const nulls = Object.fromEntries([...INDEX_COLUMNS, ...STORED_COLUMNS].map((column) => [column, null]));
      expect([managerOf({ VectorNormalType: 2 }), managerOf({ VectorNormalType: 2, ...nulls })]).toEqual([null, null]);
      for (const [at, column] of INDEX_COLUMNS.entries()) {
        const kind = (["stroke", "fill", "balloon"] as const)[at]!;
        expect(managerOf({ VectorNormalType: 2, ...nulls, [column]: 0 })).toEqual({ type: 2, source: "index", links: { ...NO_LISTS, [kind]: 0 }, stored: NO_LISTS });
      }
      for (const [at, column] of STORED_COLUMNS.entries()) {
        const kind = (["stroke", "fill", "balloon"] as const)[at]!;
        // 옛 열은 바이트 길이를 받는다. 길이 0은 빈 칸이고 NULL이 아니다.
        expect(managerOf({ VectorNormalType: 1, ...nulls, [column]: 0 })).toEqual({ type: 1, source: "columns", links: NO_LISTS, stored: { ...NO_LISTS, [kind]: 0 } });
      }
    });

    it("연결 열이 하나라도 NULL이 아니면 연결 열로 찾고, 모두 NULL일 때만 옛 열로 읽는다", () => {
      const stored = { VectorNormalStroke: 40, VectorNormalFill: BigInt(0), VectorNormalBalloon: 312 };
      expect(managerOf({ VectorNormalType: 2, ...stored })).toEqual({ type: 2, source: "columns", links: NO_LISTS, stored: { stroke: 40, fill: 0, balloon: 312 } });
      expect(managerOf({ VectorNormalType: 2, ...stored, VectorNormalFillIndex: 0 })).toEqual({
        type: 2,
        source: "index",
        links: { ...NO_LISTS, fill: 0 },
        stored: { stroke: 40, fill: 0, balloon: 312 },
      });
      // 정수가 아닌 연결 열도 NULL은 아니라서 연결 열로 찾는다. 그 목록의 번호는 없다.
      expect(managerOf({ VectorNormalType: 2, ...stored, VectorNormalStrokeIndex: "21" })).toMatchObject({ source: "index", links: NO_LISTS });
    });

    it("연결 열은 부호 없는 32비트, 관리자 표지는 부호 있는 32비트로 읽고 정수가 아니면 null이다", () => {
      const links = (values: Record<string, ClipSqliteValue>) => managerOf({ VectorNormalType: 2, ...values })!.links;
      expect(links({ VectorNormalStrokeIndex: 21, VectorNormalFillIndex: BigInt(22), VectorNormalBalloonIndex: 23 })).toEqual({ stroke: 21, fill: 22, balloon: 23 });
      expect(links({ VectorNormalStrokeIndex: -1, VectorNormalFillIndex: 2 ** 32 + 7, VectorNormalBalloonIndex: 0xffffffff })).toEqual({ stroke: 0xffffffff, fill: 7, balloon: 0xffffffff });
      expect(links({ VectorNormalStrokeIndex: "21", VectorNormalFillIndex: Uint8Array.of(1), VectorNormalBalloonIndex: null })).toEqual(NO_LISTS);

      const type = (value: ClipSqliteValue) => managerOf({ VectorNormalType: value, VectorNormalStrokeIndex: 1 })!.type;
      expect([type(3), type(0), type(-1), type(0xffffffff), type(2 ** 32 + 3), type(BigInt(1)), type("1"), type(1.5)]).toEqual([3, 0, -1, -1, 3, 1, null, null]);
    });
  });

  it("값이 있는데 안전 정수가 아닌 정수 열은 기본값을 쓰고 invalidColumns에 남긴다(NULL·없는 열은 남기지 않는다)", () => {
    const projected = projectClipLayerRow(
      cellsOf({ MainId: 1, LayerOpacity: "x", LayerOffsetX: 1.5, LayerFirstChildIndex: 2 ** 60, DrawColorMainRed: Uint8Array.of(1), VectorNormalType: 2, VectorNormalFillIndex: "", LayerClip: null, LayerLock: 3 }),
      100,
    )!;

    expect([projected.opacity, projected.offsetX, projected.firstChild, projected.drawColor, projected.vectorManager?.links.fill, projected.lock]).toEqual([256, 0, 0, null, null, 3]);
    expect(projected.invalidColumns).toEqual(["DrawColorMainRed", "LayerOpacity", "LayerFirstChildIndex", "LayerOffsetX", "VectorNormalFillIndex"]);
    expect(projectClipLayerRow(cellsOf({ MainId: 1, LayerOpacity: 128 }), 100)!.invalidColumns).toEqual([]);
  });

  it("LayerVisibility가 NULL이거나 열이 없으면 보임으로 읽고 visibilityMissing을 세운다", () => {
    const visibility = (values: Record<string, ClipSqliteValue>) => {
      const projected = projectClipLayerRow(cellsOf({ MainId: 1, ...values }), 100)!;
      return [projected.visibility, projected.visibilityMissing];
    };

    expect([visibility({}), visibility({ LayerVisibility: null }), visibility({ LayerVisibility: 0 }), visibility({ LayerVisibility: 3 })]).toEqual([
      [1, true],
      [1, true],
      [0, false],
      [3, false],
    ]);
    // 값이 있지만 정수가 아니면 없는 것이 아니라 잘못된 값이다.
    expect(projectClipLayerRow(cellsOf({ MainId: 1, LayerVisibility: "x" }), 100)).toMatchObject({ visibility: 1, visibilityMissing: false, invalidColumns: ["LayerVisibility"] });
  });

  it("표현색: LayerColorTypeIndex가 있으면 번호와 검정·흰색 체크(값이 없으면 켜짐)를 싣고, 없으면 null이다", () => {
    const colorOf = (cells: Record<string, ClipSqliteValue>) => projectClipLayerRow(cellsOf({ MainId: 1, ...cells }), 100)!.expressionColor;

    expect(colorOf({})).toBeNull();
    expect(colorOf({ LayerColorTypeIndex: null, LayerColorTypeBlackChecked: 1 })).toBeNull();
    expect(colorOf({ LayerColorTypeIndex: 2, LayerColorTypeBlackChecked: 1, LayerColorTypeWhiteChecked: 0 })).toEqual({ index: 2, black: true, white: false });
    expect(colorOf({ LayerColorTypeIndex: 1, LayerColorTypeBlackChecked: 0 })).toEqual({ index: 1, black: false, white: true });
    expect(colorOf({ LayerColorTypeIndex: 0 })).toEqual({ index: 0, black: true, white: true });
  });

  it("변환 전 그림과 마스크의 연결·오프셋은 없으면 0이다", () => {
    expect(projectClipLayerRow(cellsOf({ MainId: 1 }), 100)?.original).toEqual({ mipmap: 0, materialMipmap: 0, offsetX: 0, offsetY: 0, maskMipmap: 0, maskOffsetX: 0, maskOffsetY: 0 });
    const cells = {
      MainId: 1, TimeLineOriginalMipmap: 11, ResizableOriginalMipmap: 12, TimeLineRenderOriginalOffsetX: 13, TimeLineRenderOriginalOffsetY: -14,
      TimeLineOriginalMaskMipmap: 15, TimeLineMaskOriginalOffsetX: -16, TimeLineMaskOriginalOffsetY: 17,
    };
    expect(projectClipLayerRow(cellsOf(cells), 100)?.original).toEqual({ mipmap: 11, materialMipmap: 12, offsetX: 13, offsetY: -14, maskMipmap: 15, maskOffsetX: -16, maskOffsetY: 17 });
  });

  it("TimeLineLayerKeyFrameEnabled가 1일 때만 키프레임이 켜졌다고 본다", () => {
    const keyframe = (value: ClipSqliteValue | undefined) => projectClipLayerRow(cellsOf(value === undefined ? { MainId: 1 } : { MainId: 1, TimeLineLayerKeyFrameEnabled: value }), 100)!.keyframeEnabled;

    expect([1, 0, 2, null, undefined, "1"].map(keyframe)).toEqual([true, false, false, false, false, false]);
  });

  it("LayerEffectAttached가 1일 때만 레이어 효과가 켜졌다고 본다(S1 03)", () => {
    const attached = (value: ClipSqliteValue | undefined) => projectClipLayerRow(cellsOf(value === undefined ? { MainId: 1 } : { MainId: 1, LayerEffectAttached: value }), 100)!.effectsAttached;

    expect([1, BigInt(1), 0, 2, null, undefined, "1"].map(attached)).toEqual([true, true, false, false, false, false, false]);
  });

  it("EffectRangeType이 0이 아닐 때만 마스크로 자른 모양에 효과를 건다고 본다(31차 개정)", () => {
    const masksFirst = (value: ClipSqliteValue | undefined) => projectClipLayerRow(cellsOf(value === undefined ? { MainId: 1 } : { MainId: 1, EffectRangeType: value }), 100)!.masksBeforeEffects;

    expect([1, 2, 0, null, undefined, "1"].map(masksFirst)).toEqual([true, true, false, false, false, false]);
  });

  it("출력 속성은 OutputAttribute를 쓰고, 그 칸이 비었으면 DraftLayer가 0이 아닌지로 정한다(31차 개정)", () => {
    const attribute = (cells: Record<string, ClipSqliteValue>) => projectClipLayerRow(cellsOf({ MainId: 1, ...cells }), 100)!.outputAttribute;

    expect([attribute({}), attribute({ DraftLayer: 0 }), attribute({ DraftLayer: 7 })]).toEqual([0, 0, 1]);
    expect([attribute({ OutputAttribute: null, DraftLayer: 1 }), attribute({ OutputAttribute: 0, DraftLayer: 1 }), attribute({ OutputAttribute: 3 })]).toEqual([1, 0, 3]);
  });

  it("AnimationFolder는 값이 0이 아닌지, 오디오·선택 영역·보이스 표지는 칸이 NULL이 아닌지로 본다(31차 개정)", () => {
    const project = (cells: Record<string, ClipSqliteValue>) => projectClipLayerRow(cellsOf({ MainId: 1, ...cells }), 100)!;

    expect([null, 0, 1].map((AnimationFolder) => project({ AnimationFolder }).animationFolder)).toEqual([false, false, true]);
    expect(project({ AudioLayer: 0, SelectAreaLayerInfo: 0, VoiceSpeakParam: 0 }).markers).toEqual({ ...NO_MARKERS, audio: true, selectionArea: true, voice: true });
    expect(project({ AudioLayer: null, SelectAreaLayerInfo: null, VoiceSpeakParam: null }).markers).toEqual(NO_MARKERS);
  });

  it("이름과 UUID는 maxTextCharacters에서 자른다", () => {
    const projected = projectClipLayerRow(cellsOf({ MainId: 1, LayerName: "가".repeat(30), LayerUuid: "u".repeat(30) }), 8)!;

    expect(projected.name).toBe("가".repeat(8));
    expect(projected.uuid).toBe("u".repeat(8));
  });
});

describe("classifyClipLayer: 판정 순서", () => {
  const withMarkers = (markers: Partial<ClipLayerMarkers>, rest: Partial<ClipLayerRow> = {}): ClipLayerRow => row(1, { markers: { ...NO_MARKERS, ...markers }, ...rest });

  it("S1의 순서대로 앞선 조건이 이긴다", () => {
    expect(classifyClipLayer(withMarkers({ text: true, fill: true }, { layerType: 1584 }), true)).toBe("paper");
    expect(classifyClipLayer(withMarkers({ text: true }, { layerType: 800 }), true)).toBe("story-info");
    expect(classifyClipLayer(withMarkers({ text: true, fill: true }, { folder: 1, layerType: 1 }), true)).toBe("folder");
    expect(classifyClipLayer(withMarkers({ text: true, fill: true, filter: true }), true)).toBe("text");
    expect(classifyClipLayer(withMarkers({ fill: true, filter: true }), true)).toBe("fill");
    expect(classifyClipLayer(withMarkers({ filter: true, audio: true }), true)).toBe("adjustment");
    expect(classifyClipLayer(withMarkers({ audio: true, model3d: true }), true)).toBe("audio");
    expect(classifyClipLayer(withMarkers({ model3d: true, imageMaterial: true }), true)).toBe("model3d");
    expect(classifyClipLayer(withMarkers({ imageMaterial: true }), true)).toBe("image-material");
    expect(classifyClipLayer(withMarkers({}, { layerType: 1 }), true)).toBe("vector");
    expect(classifyClipLayer(withMarkers({}, { layerType: 1 }), false)).toBe("raster");
  });

  it("LayerType: 비트 12는 색조 보정, 비트 0은 래스터, 그 밖은 other", () => {
    expect(classifyClipLayer(row(1, { layerType: 4096 }), false)).toBe("adjustment");
    expect(classifyClipLayer(row(1, { layerType: 4098 }), false)).toBe("adjustment");
    expect(classifyClipLayer(row(1, { layerType: 4097 }), false)).toBe("adjustment");
    expect(classifyClipLayer(row(1, { layerType: 1 }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { layerType: 3 }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { layerType: 2 }), false)).toBe("other");
    expect(classifyClipLayer(row(1, { layerType: 0 }), false)).toBe("other");
    expect(classifyClipLayer(row(1, { layerType: 256 }), false)).toBe("other");
    expect(classifyClipLayer(row(1, { layerType: 512 }), false)).toBe("other");
    expect(classifyClipLayer(row(1, { layerType: 8720 }), false)).toBe("other");
  });

  it("키프레임 레이어는 다른 판정이 모두 빠진 LayerType 0 레이어에 키프레임이 켜졌을 때다(R0 실측)", () => {
    expect(classifyClipLayer(row(1, { layerType: 0, keyframeEnabled: true }), false)).toBe("keyframe");
    expect(classifyClipLayer(row(1, { layerType: 2, keyframeEnabled: true }), false)).toBe("keyframe");
    // 래스터·벡터·폴더에 켜진 키프레임은 종류를 바꾸지 않는다.
    expect(classifyClipLayer(row(1, { layerType: 1, keyframeEnabled: true }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { layerType: 0, keyframeEnabled: true, markers: { ...NO_MARKERS, vectorStroke: true } }), false)).toBe("vector");
    expect(classifyClipLayer(row(1, { layerType: 0, keyframeEnabled: true, folder: 1 }), false)).toBe("folder");
    expect(classifyClipLayer(row(1, { layerType: 256, keyframeEnabled: true }), false)).toBe("other");
  });

  it("표현색 번호는 0 컬러, 1 그레이, 2 모노크롬이고, 덮임 정도로 칠할 회색은 그레이·모노크롬에서 한쪽만 켜졌을 때만 있다", () => {
    expect([0, 1, 2, 3, -1].map(clipExpressionColorMode)).toEqual(["color", "gray", "monochrome", null, null]);
    const gray = (index: number, black: boolean, white: boolean) => clipCoverageGray({ expressionColor: { index, black, white } });
    expect([gray(1, true, false), gray(2, true, false), gray(1, false, true), gray(2, false, true)]).toEqual([0, 0, 255, 255]);
    expect([gray(1, true, true), gray(2, false, false), gray(0, true, false), gray(3, true, false)]).toEqual([null, null, null, null]);
    expect(clipCoverageGray({ expressionColor: null })).toBeNull();
  });

  it("그린 것이 없는 벡터는 마스크 비트(2)를 뗀 LayerType이 0이고 획 열이 있을 때다", () => {
    expect(classifyClipLayer(withMarkers({ vectorStroke: true }, { layerType: 0 }), false)).toBe("vector");
    // S1 03: 마스크를 붙인 벡터 레이어는 LayerType이 2다.
    expect(classifyClipLayer(withMarkers({ vectorStroke: true }, { layerType: 2 }), false)).toBe("vector");
    expect(classifyClipLayer(withMarkers({ vectorStroke: true }, { layerType: 4 }), false)).toBe("other");
    expect(classifyClipLayer(withMarkers({ vectorStroke: true }, { layerType: 6 }), false)).toBe("other");
    expect(classifyClipLayer(withMarkers({ vectorStroke: true }, { layerType: 1 }), false)).toBe("raster");
    expect(classifyClipLayer(withMarkers({ vectorStroke: true }, { layerType: 3 }), false)).toBe("raster");
    // 옛 목록 열만 쓰는 벡터 레이어는 목록 표에 행도 획 연결 열도 없다. 벡터 관리자가 있으면 벡터다(30차 개정).
    const vectorManager: ClipLayerVectorManager = { type: 0, source: "columns", links: { stroke: null, fill: null, balloon: null }, stored: { stroke: 264, fill: null, balloon: null } };
    expect([0, 2, 4, 1, 3].map((layerType) => classifyClipLayer(row(1, { layerType, vectorManager }), false))).toEqual(["vector", "vector", "other", "raster", "raster"]);
    expect(classifyClipLayer(row(1, { layerType: 0, vectorManager, keyframeEnabled: true }), false)).toBe("vector");
    expect(classifyClipLayer(withMarkers({ text: true }, { layerType: 0, vectorManager }), false)).toBe("text");
  });

  it("용지와 작품 정보는 폴더 비트가 있어도 폴더보다 먼저 판정되고, 마스크 비트(2)는 떼고 비교한다", () => {
    expect(classifyClipLayer(row(1, { layerType: 1584, folder: 1 }), false)).toBe("paper");
    expect(classifyClipLayer(row(1, { layerType: 800, folder: 1 }), false)).toBe("story-info");
    expect(classifyClipLayer(row(1, { layerType: 800, folder: 0 }), false)).toBe("story-info");
    expect(classifyClipLayer(row(1, { layerType: 1586 }), false)).toBe("paper");
    expect(classifyClipLayer(row(1, { layerType: 802 }), false)).toBe("story-info");
    expect(classifyClipLayer(row(1, { layerType: 1585 }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { layerType: 1587 }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { layerType: 801 }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { layerType: 1588 }), false)).toBe("other");
  });

  it("마스크 비트를 뗀 값으로 필터 비트를 본다(4098은 마스크가 있는 색조 보정)", () => {
    expect(classifyClipLayer(row(1, { layerType: 4098 }), false)).toBe("adjustment");
    expect(classifyClipLayer(row(1, { layerType: 4099 }), false)).toBe("adjustment");
  });

  it("텍스트 표지는 LayerType의 필터 비트(4096)와 래스터 비트(1)보다 앞선다", () => {
    expect(classifyClipLayer(withMarkers({ text: true }, { layerType: 4097 }), false)).toBe("text");
    expect(classifyClipLayer(withMarkers({ text: true }, { layerType: 1 }), false)).toBe("text");
    expect(classifyClipLayer(withMarkers({ fill: true }, { layerType: 4097 }), false)).toBe("fill");
  });

  it("컷 틀 폴더: 폴더이면서 ComicFrameLineMipmap이 있을 때만 frame-folder다", () => {
    expect(classifyClipLayer(withMarkers({ frameLine: true }, { folder: 1, layerType: 0 }), false)).toBe("frame-folder");
    expect(classifyClipLayer(withMarkers({ frameLine: true }, { folder: 17, layerType: 0 }), false)).toBe("frame-folder");
    expect(classifyClipLayer(withMarkers({ frameLine: true, text: true, fill: true }, { folder: 1 }), false)).toBe("frame-folder");
    expect(classifyClipLayer(withMarkers({}, { folder: 1 }), false)).toBe("folder");
    // 폴더가 아니면 표지가 있어도 종류를 바꾸지 못한다.
    expect(classifyClipLayer(withMarkers({ frameLine: true }, { folder: 0, layerType: 1 }), false)).toBe("raster");
    expect(classifyClipLayer(withMarkers({ frameLine: true }, { folder: 0, layerType: 0 }), false)).toBe("other");
    // 용지·작품 정보가 먼저다.
    expect(classifyClipLayer(withMarkers({ frameLine: true }, { folder: 1, layerType: 1584 }), false)).toBe("paper");
    expect(classifyClipLayer(withMarkers({ frameLine: true }, { folder: 1, layerType: 800 }), false)).toBe("story-info");
  });

  it("폴더 비트는 비트 0만 본다", () => {
    expect(classifyClipLayer(row(1, { folder: 1 }), false)).toBe("folder");
    expect(classifyClipLayer(row(1, { folder: 17 }), false)).toBe("folder");
    expect(classifyClipLayer(row(1, { folder: 16, layerType: 1 }), false)).toBe("raster");
    expect(classifyClipLayer(row(1, { folder: 2, layerType: 1 }), false)).toBe("raster");
  });
});

describe("flattenClipLayerTree", () => {
  const report = () => {
    const reports: Array<[string, string]> = [];
    return { reports, fn: (code: string, message: string) => void reports.push([code, message]) };
  };
  const OPTIONS = { maxLayers: 100, maxDepth: 64 };
  const mapOf = (...rows: ClipLayerRow[]): Map<number, ClipLayerRow> => new Map(rows.map((entry) => [entry.id, entry]));

  it("루트가 없으면 빈 배열이다", () => {
    const { fn } = report();

    expect(flattenClipLayerTree(mapOf(row(2)), 1, OPTIONS, fn)).toEqual([]);
  });

  it("아래에서 위로 이어진 연결을 위쪽 먼저의 깊이 우선 순서로 펼친다", () => {
    const { fn, reports } = report();
    const rows = mapOf(
      row(1, { folder: 1, firstChild: 2 }),
      row(2, { next: 3 }),
      row(3, { folder: 1, firstChild: 5, next: 4 }),
      row(5, { next: 6 }),
      row(6),
      row(4),
    );
    const flat = flattenClipLayerTree(rows, 1, OPTIONS, fn);

    expect(flat.map((entry) => [entry.row.id, entry.depth, entry.parentIndex])).toEqual([
      [4, 0, null],
      [3, 0, null],
      [6, 1, 1],
      [5, 1, 1],
      [2, 0, null],
    ]);
    expect(reports).toEqual([]);
  });

  it("순환 연결은 보고하고 끊는다(자기 자신, 루트로 돌아옴, 형제 되감기)", () => {
    for (const rows of [
      mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { next: 2 })),
      mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { next: 1 })),
      mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { next: 3 }), row(3, { next: 2 })),
    ]) {
      const { fn, reports } = report();
      const flat = flattenClipLayerTree(rows, 1, OPTIONS, fn);

      expect(flat.length).toBeGreaterThanOrEqual(1);
      expect(flat.length).toBeLessThanOrEqual(2);
      expect(reports.map(([code]) => code)).toEqual(["clip-layer-link-cycle"]);
    }
  });

  it("폴더가 자기 자신을 자식으로 가리켜도 한 번만 나온다", () => {
    const { fn, reports } = report();
    const flat = flattenClipLayerTree(mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { folder: 1, firstChild: 2 })), 1, OPTIONS, fn);

    expect(flat.map((entry) => entry.row.id)).toEqual([2]);
    expect(reports.map(([code]) => code)).toEqual(["clip-layer-link-cycle"]);
  });

  it("없는 행을 가리키는 연결은 거기서 끊는다", () => {
    const { fn, reports } = report();
    const flat = flattenClipLayerTree(mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { next: 9 })), 1, OPTIONS, fn);

    expect(flat.map((entry) => entry.row.id)).toEqual([2]);
    expect(reports.map(([code]) => code)).toEqual(["clip-layer-link-missing"]);
  });

  it("폴더가 아닌 레이어의 자식 연결은 따라가지 않고 보고한다", () => {
    const { fn, reports } = report();
    const flat = flattenClipLayerTree(mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { firstChild: 3 }), row(3)), 1, OPTIONS, fn);

    expect(flat.map((entry) => entry.row.id)).toEqual([2]);
    expect(reports.map(([code]) => code)).toEqual(["clip-layer-children-ignored"]);
  });

  it("폴더가 아닌 레이어의 자식은 건너뛰어도 뒤따르는 형제는 계속 읽는다", () => {
    const { fn, reports } = report();
    const rows = mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { firstChild: 9, next: 3 }), row(3, { next: 4 }), row(4), row(9));
    const flat = flattenClipLayerTree(rows, 1, OPTIONS, fn);

    expect(flat.map((entry) => entry.row.id)).toEqual([4, 3, 2]);
    expect(reports.map(([code]) => code)).toEqual(["clip-layer-children-ignored"]);
    expect(reports[0]![1]).toContain("2");
  });

  it("컷 틀 폴더도 일반 폴더처럼 자식을 따라간다", () => {
    const { fn, reports } = report();
    const frame = row(2, { folder: 1, firstChild: 3, markers: { ...NO_MARKERS, frameLine: true } });
    const flat = flattenClipLayerTree(mapOf(row(1, { folder: 1, firstChild: 2 }), frame, row(3)), 1, OPTIONS, fn);

    expect(flat.map((entry) => [entry.row.id, entry.parentIndex, entry.depth])).toEqual([[2, null, 0], [3, 0, 1]]);
    expect(reports).toEqual([]);
  });

  it("자식 연결이 0인 일반 레이어는 보고하지 않는다", () => {
    const { fn, reports } = report();
    flattenClipLayerTree(mapOf(row(1, { folder: 1, firstChild: 2 }), row(2)), 1, OPTIONS, fn);

    expect(reports).toEqual([]);
  });

  it("중첩 깊이 상한: 깊이 maxDepth의 레이어까지 읽고 그 폴더의 자식부터 버린다", () => {
    const chain = (depthOfLeaf: number): Map<number, ClipLayerRow> => {
      const rows: ClipLayerRow[] = [row(1, { folder: 1, firstChild: 2 })];
      for (let id = 2; id <= depthOfLeaf + 1; id += 1) rows.push(row(id, { folder: 1, firstChild: id + 1 }));
      rows.push(row(depthOfLeaf + 2));
      return mapOf(...rows);
    };
    const { fn, reports } = report();
    // 깊이 0..3의 폴더 4개 + 깊이 4의 잎: maxDepth 4면 잎까지 읽는다.
    expect(flattenClipLayerTree(chain(4), 1, { maxLayers: 100, maxDepth: 4 }, fn).map((entry) => entry.depth)).toEqual([0, 1, 2, 3, 4]);
    expect(reports).toEqual([]);
    const cut = flattenClipLayerTree(chain(4), 1, { maxLayers: 100, maxDepth: 3 }, fn);
    expect(cut.map((entry) => entry.depth)).toEqual([0, 1, 2, 3]);
    expect(reports.map(([code]) => code)).toEqual(["clip-group-depth-exceeded"]);
  });

  it("깊이 상한에 걸린 빈 폴더는 보고하지 않는다", () => {
    const { fn, reports } = report();
    const flat = flattenClipLayerTree(mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { folder: 1 })), 1, { maxLayers: 100, maxDepth: 0 }, fn);

    expect(flat.map((entry) => entry.row.id)).toEqual([2]);
    expect(reports).toEqual([]);
  });

  it("깊이 상한에 걸린 폴더 뒤의 형제와 다른 폴더의 레이어는 계속 읽는다", () => {
    const { fn, reports } = report();
    // 위에서 아래로: 루트 → [A 폴더 → [F 폴더(자식 X를 가짐), Y], Z]. 연결은 아래에서 위로 이어진다.
    const rows = mapOf(
      row(1, { folder: 1, firstChild: 8 }),
      row(8, { next: 2 }),
      row(2, { folder: 1, firstChild: 5 }),
      row(5, { next: 3 }),
      row(3, { folder: 1, firstChild: 9 }),
      row(9),
    );
    const flat = flattenClipLayerTree(rows, 1, { maxLayers: 100, maxDepth: 1 }, fn);

    expect(flat.map((entry) => [entry.row.id, entry.depth])).toEqual([[2, 0], [3, 1], [5, 1], [8, 0]]);
    expect(reports.map(([code]) => code)).toEqual(["clip-group-depth-exceeded"]);
  });

  it("maxLayers에서 멈추고 보고한다(경계 포함)", () => {
    const rows = mapOf(row(1, { folder: 1, firstChild: 2 }), row(2, { next: 3 }), row(3, { next: 4 }), row(4));
    const exact = report();
    expect(flattenClipLayerTree(rows, 1, { maxLayers: 3, maxDepth: 64 }, exact.fn)).toHaveLength(3);
    expect(exact.reports).toEqual([]);
    const over = report();
    expect(flattenClipLayerTree(rows, 1, { maxLayers: 2, maxDepth: 64 }, over.fn)).toHaveLength(2);
    expect(over.reports.map(([code]) => code)).toEqual(["clip-layer-limit"]);
  });

  it("긴 형제 목록(1만 개)도 재귀 없이 처리한다", () => {
    const { fn } = report();
    const count = 10_000;
    const rows = [row(1, { folder: 1, firstChild: 2 })];
    for (let id = 2; id < count + 2; id += 1) rows.push(row(id, { next: id + 1 < count + 2 ? id + 1 : 0 }));
    const flat = flattenClipLayerTree(mapOf(...rows), 1, { maxLayers: 20_000, maxDepth: 64 }, fn);

    expect(flat).toHaveLength(count);
    expect(flat[0]!.row.id).toBe(count + 1);
    expect(flat[count - 1]!.row.id).toBe(2);
  });

  it("깊은 중첩(64단계)도 재귀 없이 처리한다", () => {
    const { fn } = report();
    const rows = [row(1, { folder: 1, firstChild: 2 })];
    for (let id = 2; id <= 65; id += 1) rows.push(row(id, { folder: 1, firstChild: id < 65 ? id + 1 : 0 }));
    const flat = flattenClipLayerTree(mapOf(...rows), 1, OPTIONS, fn);

    expect(flat.map((entry) => entry.depth)).toEqual(Array.from({ length: 64 }, (_, index) => index));
    expect(flat[63]!.parentIndex).toBe(62);
  });
});
