import { describe, expect, it, vi } from "vitest";

import { resolveStudioPsdSkipEntry } from "./status-i18n/studio-producer-error-i18n-psd-import";
import {
  flattenPsdLayers,
  importPsdFile,
  inspectPsdHeader,
  mapPsdBlendMode,
  MAX_PSD_GROUP_DEPTH,
  placementForLayer,
  preflightPsdImport,
  PSD_IMPORT_MAX_DECODED_BYTES,
  PSD_IMPORT_MAX_DIMENSION_PX,
  PSD_IMPORT_MAX_FILE_BYTES,
  createPsdEncodedPngAccountant,
  estimatePsdDataUrlDecodedBytes,
  PSD_IMPORT_MAX_ENCODED_PNG_BYTES,
  psdImportResultMessage,
  type PsdImportDeps,
  type PsdImportedElement,
} from "./studio-psd-import";

import type { Layer, Psd } from "ag-psd";

// ── 픽스처 헬퍼 — ag-psd Layer/Psd 는 필드가 전부 optional 이라 필요한 것만 채운다 ──────────

function fakeCanvas(
  dataUrl = "data:image/png;base64,AAAA",
  width = 100,
  height = 100,
): HTMLCanvasElement {
  return { width, height, toDataURL: () => dataUrl } as unknown as HTMLCanvasElement;
}

/** 리프(비그룹) 레이어 — 기본으로 100x100 bounds + 캔버스를 채워 "정상 임포트 가능" 상태로 만든다. */
function leaf(over: Partial<Layer> = {}): Layer {
  return { left: 0, top: 0, right: 100, bottom: 100, canvas: fakeCanvas(), ...over };
}

/** 그룹(폴더) 레이어 — children 배열(빈 배열 포함)이 있으면 ag-psd 상 그룹으로 취급된다. */
function group(children: Layer[], over: Partial<Layer> = {}): Layer {
  return { children, ...over };
}

function samplePsd(children: Layer[] = [], overrides: Partial<Psd> = {}): Psd {
  return { width: 720, height: 1080, children, ...overrides };
}

function psdHeader(overrides: {
  version?: 1 | 2;
  channels?: number;
  width?: number;
  height?: number;
  bitsPerChannel?: 1 | 8 | 16 | 32;
  colorMode?: number;
} = {}): ArrayBuffer {
  const buffer = new ArrayBuffer(26);
  const view = new DataView(buffer);
  view.setUint32(0, 0x38425053, false);
  view.setUint16(4, overrides.version ?? 1, false);
  view.setUint16(12, overrides.channels ?? 4, false);
  view.setUint32(14, overrides.height ?? 1080, false);
  view.setUint32(18, overrides.width ?? 720, false);
  view.setUint16(22, overrides.bitsPerChannel ?? 8, false);
  view.setUint16(24, overrides.colorMode ?? 3, false);
  return buffer;
}

describe("PSD/PSB clean-room header preflight", () => {
  it("reads the public 8BPS header without invoking the bitmap decoder", () => {
    expect(inspectPsdHeader(psdHeader())).toEqual({
      container: "psd",
      version: 1,
      width: 720,
      height: 1080,
      channels: 4,
      bitsPerChannel: 8,
      colorModeCode: 3,
      colorMode: "RGB",
    });
  });

  it("fails PSB, high bit depth, unsupported color space, and unsafe dimensions closed", () => {
    expect(preflightPsdImport(psdHeader({ version: 2 }), "large.psb")).toMatchObject({
      canImport: false,
      header: { container: "psb" },
      blockingReasons: [expect.objectContaining({ code: "blockedPsb" })],
    });
    expect(preflightPsdImport(psdHeader({ bitsPerChannel: 16 }))).toMatchObject({
      canImport: false,
      blockingReasons: [expect.objectContaining({ code: "blockedBitDepth" })],
    });
    expect(preflightPsdImport(psdHeader({ colorMode: 4 }))).toMatchObject({
      canImport: false,
      blockingReasons: [expect.objectContaining({ code: "blockedColorMode" })],
    });
    expect(preflightPsdImport(
      psdHeader({ width: PSD_IMPORT_MAX_DIMENSION_PX + 1 }),
    )).toMatchObject({
      canImport: false,
      blockingReasons: [expect.objectContaining({ code: "blockedDimension" })],
    });
  });

  it("allows bounded grayscale/indexed input but records the sRGB raster conversion", () => {
    const preflight = preflightPsdImport(psdHeader({ colorMode: 1 }));
    expect(preflight.canImport).toBe(true);
    expect(preflight.lossManifest.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        feature: "color-space",
        disposition: "rasterized",
        code: "decisionColorSpaceConverted",
        params: expect.objectContaining({ colorMode: expect.stringContaining("Grayscale") }),
      }),
    ]));
    expect(preflight.lossManifest.target).toMatchObject({
      container: "studio",
      bitsPerChannel: 8,
      colorMode: "sRGB",
    });
  });
});

describe("flattenPsdLayers", () => {
  it("빈 문서는 빈 배열을 반환한다", () => {
    expect(flattenPsdLayers(samplePsd([]))).toEqual([]);
  });

  it("평면 PSD 레코드의 뒤→앞 순서를 Studio에서도 유지한다", () => {
    const psd = samplePsd([leaf({ name: "A" }), leaf({ name: "B" }), leaf({ name: "C" })]);
    expect(flattenPsdLayers(psd).map((f) => f.name)).toEqual(["A", "B", "C"]);
  });

  it("중첩 그룹을 제자리에서 펼쳐 전체 문서의 앞뒤 순서를 보존한다", () => {
    // PSD 레코드: A(맨 뒤), G(X,Y 포함), B(맨 앞) → 각 형제 순서를 보존해 [A,X,Y,B].
    const psd = samplePsd([
      leaf({ name: "A" }),
      group([leaf({ name: "X" }), leaf({ name: "Y" })], { name: "G" }),
      leaf({ name: "B" }),
    ]);
    expect(flattenPsdLayers(psd).map((f) => f.name)).toEqual(["A", "X", "Y", "B"]);
  });

  it("그룹 불투명도를 자식에 곱연산으로 누적한다", () => {
    const psd = samplePsd([group([leaf({ opacity: 0.5 })], { opacity: 0.5 })]);
    expect(flattenPsdLayers(psd)[0].opacity).toBeCloseTo(0.25);
  });

  it("그룹 숨김을 자식에 OR 로 누적한다(자식 자신은 숨김이 아니어도)", () => {
    const psd = samplePsd([group([leaf({ hidden: false })], { hidden: true })]);
    expect(flattenPsdLayers(psd)[0].hidden).toBe(true);
  });

  it("bounds(left/top/width/height) 를 right-left/bottom-top 으로 계산한다", () => {
    const psd = samplePsd([leaf({ left: 20, top: 30, right: 120, bottom: 180 })]);
    expect(flattenPsdLayers(psd)[0]).toMatchObject({ left: 20, top: 30, width: 100, height: 150 });
  });

  it("조정 레이어는 canvas 없이도 즉시 skipReason:adjustment 로 표시된다", () => {
    const psd = samplePsd([leaf({ name: "톤보정", adjustment: { type: "invert" }, canvas: undefined })]);
    const flat = flattenPsdLayers(psd);
    expect(flat).toHaveLength(1);
    expect(flat[0].skipReason).toBe("adjustment");
  });

  it("bounds 가 비어 있으면(width 또는 height 0) skipReason:empty-bounds", () => {
    const psd = samplePsd([leaf({ left: 10, top: 10, right: 10, bottom: 10 })]);
    expect(flattenPsdLayers(psd)[0].skipReason).toBe("empty-bounds");
  });

  it("bounds 는 있지만 canvas 가 없으면 skipReason:no-canvas", () => {
    const psd = samplePsd([{ left: 0, top: 0, right: 50, bottom: 50 }]);
    expect(flattenPsdLayers(psd)[0].skipReason).toBe("no-canvas");
  });

  it("정상 리프(bounds+canvas 있음, adjustment 아님)는 skipReason 이 없다", () => {
    const psd = samplePsd([leaf({ name: "OK" })]);
    expect(flattenPsdLayers(psd)[0].skipReason).toBeUndefined();
  });

  it("이름 없는 레이어는 최종 Studio 순서 기준 순번으로 '레이어 N' 폴백을 받는다", () => {
    const psd = samplePsd([leaf(), leaf()]); // ag-psd 순서: 1번째=맨 아래, 2번째=맨 위
    expect(flattenPsdLayers(psd).map((f) => f.name)).toEqual(["레이어 1", "레이어 2"]);
  });
});

describe("mapPsdBlendMode", () => {
  it("normal → source-over", () => {
    expect(mapPsdBlendMode("normal")).toBe("source-over");
  });

  it("알려진 모드는 Studio 문자열로 매핑된다", () => {
    expect(mapPsdBlendMode("multiply")).toBe("multiply");
    expect(mapPsdBlendMode("color burn")).toBe("color-burn");
    expect(mapPsdBlendMode("hard light")).toBe("hard-light");
  });

  it("undefined 는 source-over 로 방어한다", () => {
    expect(mapPsdBlendMode(undefined)).toBe("source-over");
  });

  it("Canvas 합성에 대응 개념이 없는 모드는 source-over 로 방어한다", () => {
    expect(mapPsdBlendMode("dissolve")).toBe("source-over");
    expect(mapPsdBlendMode("pass through")).toBe("source-over");
  });
});

describe("placementForLayer", () => {
  it("targetWidth/psdWidth 비율로 bounds 를 균일 스케일한다", () => {
    const result = placementForLayer({ left: 100, top: 200, width: 300, height: 400 }, 1440, 720);
    expect(result).toEqual({ x: 50, y: 100, width: 150, height: 200, scale: 0.5 });
  });

  it("확대는 하지 않는다(스케일 상한 1)", () => {
    const result = placementForLayer({ left: 10, top: 10, width: 100, height: 100 }, 360, 720);
    expect(result).toEqual({ x: 10, y: 10, width: 100, height: 100, scale: 1 });
  });

  it("psdWidth/targetWidth 가 0 이하이면 스케일 1로 방어한다", () => {
    expect(placementForLayer({ left: 0, top: 0, width: 10, height: 10 }, 0, 720).scale).toBe(1);
    expect(placementForLayer({ left: 0, top: 0, width: 10, height: 10 }, 720, 0).scale).toBe(1);
  });
});

describe("psdImportResultMessage", () => {
  function stubElement(): PsdImportedElement {
    return { id: "x", type: "image", src: "data:", x: 0, y: 0, width: 1, height: 1, rotation: 0 };
  }

  it("알림이 없으면 레이어 개수만 표시한다", () => {
    const msg = psdImportResultMessage({
      elements: [stubElement(), stubElement()],
      sourceWidth: 1,
      sourceHeight: 1,
      scale: 1,
      skipped: [],
    });
    expect(msg).toBe("PSD 준비 완료: 레이어 2개");
  });

  it("알림이 있으면 건수를 이어붙인다", () => {
    const msg = psdImportResultMessage({
      elements: [],
      sourceWidth: 1,
      sourceHeight: 1,
      scale: 1,
      skipped: [{ code: "emptyBounds", params: { name: "a" } }, { code: "emptyBounds", params: { name: "b" } }],
    });
    expect(msg).toBe("PSD 준비 완료: 레이어 0개 · 알림 2건");
  });
});

describe("importPsdFile (원본 PNG 보존, 마스크 및 손실 보고)", () => {
  function depsFor(
    psd: Psd,
    downscaleImpl?: PsdImportDeps["downscaleImpl"],
    rasterizeMaskImpl?: PsdImportDeps["rasterizeMaskImpl"],
  ): PsdImportDeps {
    return {
      readPsdImpl: () => psd,
      downscaleImpl: downscaleImpl ?? (async (dataUrl) => dataUrl),
      rasterizeMaskImpl,
    };
  }

  it("리프 레이어 하나를 위치/크기가 스케일된 이미지 요소로 변환한다", async () => {
    const psd = samplePsd(
      [leaf({ name: "배경", left: 0, top: 0, right: 1440, bottom: 2160 })],
      { width: 1440, height: 2160 }
    );
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));

    expect(result.sourceWidth).toBe(1440);
    expect(result.sourceHeight).toBe(2160);
    expect(result.scale).toBe(0.5);
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).toMatchObject({
      type: "image",
      x: 0,
      y: 0,
      width: 720,
      height: 1080,
      rotation: 0,
      name: "배경",
    });
    expect(result.elements[0].opacity).toBeUndefined();
    expect(result.elements[0].blendMode).toBeUndefined();
    expect(result.elements[0].hidden).toBeUndefined();
    expect(result.skipped).toEqual([]);
  });

  it("조정 레이어는 이미지 요소가 아니라 조정 레이어 명세로 복원된다", async () => {
    const psd = samplePsd([leaf({ name: "톤보정", adjustment: { type: "invert" } })]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.elements).toHaveLength(0);
    expect(result.skipped).toEqual([]);
    expect(result.adjustmentLayers).toHaveLength(1);
    expect(result.adjustmentLayers?.[0]).toMatchObject({
      name: "톤보정",
      kind: "invert",
      parameters: {},
      stackIndex: 0,
    });
    expect(result.lossManifest?.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        feature: "adjustment-layer",
        disposition: "preserved",
        count: 1,
      }),
    ]));
  });

  it("조정 레이어의 마스크도 래스터와 같은 경로로 maskSrc에 보존된다", async () => {
    const mask = { top: 0, left: 0, bottom: 100, right: 100 };
    const psd = samplePsd([
      leaf({ name: "마스크조정", adjustment: { type: "invert" }, mask }),
    ]);
    const captured: Parameters<NonNullable<PsdImportDeps["rasterizeMaskImpl"]>>[0][] = [];
    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, undefined, (input) => {
        captured.push(input);
        return { maskSrc: "data:image/png;base64,ADJMASK", warnings: [] };
      }),
    );
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({ masks: [{ kind: "primary", mask }] });
    expect(result.adjustmentLayers?.[0]).toMatchObject({
      kind: "invert",
      maskSrc: "data:image/png;base64,ADJMASK",
    });
    expect(result.adjustmentLayers?.[0]?.maskEnabled).toBeUndefined();
    expect(result.skipped).toEqual([]);
  });

  it("조정 레이어의 꺼진 마스크는 maskEnabled=false로, 실패한 마스크는 경고만 남긴다", async () => {
    const offPsd = samplePsd([
      leaf({ name: "꺼진조정", adjustment: { type: "invert" }, mask: { disabled: true } }),
    ]);
    const off = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(offPsd, undefined, () => ({
        maskSrc: "data:image/png;base64,OFFMASK",
        disabled: true,
        warnings: [],
      })),
    );
    expect(off.adjustmentLayers?.[0]).toMatchObject({
      maskSrc: "data:image/png;base64,OFFMASK",
      maskEnabled: false,
    });

    const brokenPsd = samplePsd([
      leaf({ name: "손상조정", adjustment: { type: "invert" }, mask: {} }),
    ]);
    const broken = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(brokenPsd, undefined, () => ({
        warnings: ["마스크 픽셀 데이터가 없거나 손상되어 원본 레이어를 가리지 않고 가져왔어요."],
      })),
    );
    // 조정 레이어 자체는 복원되고 마스크만 빠진다 — 침묵하지 않는다.
    expect(broken.adjustmentLayers?.[0]?.kind).toBe("invert");
    expect(broken.adjustmentLayers?.[0]?.maskSrc).toBeUndefined();
    expect(broken.skipped.map(resolveStudioPsdSkipEntry).join(" ")).toContain("손상조정");
  });

  it("전수 대응 4종(흑백·포토 필터·선택 색상·컬러 룩업)도 조정 레이어로 복원된다", async () => {
    const psd = samplePsd([
      leaf({ name: "흑백1", adjustment: { type: "black & white", reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 } }),
      leaf({ name: "필터1", adjustment: { type: "photo filter", color: { r: 236, g: 138, b: 0 }, density: 25, preserveLuminosity: true } }),
      leaf({ name: "선택1", adjustment: { type: "selective color", mode: "absolute", reds: { c: 10, m: 0, y: 0, k: 0 } } }),
      leaf({ name: "룩업1", adjustment: { type: "color lookup", lookupType: "3dlut", lut3DFileName: "look.cube" } }),
    ]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.adjustmentLayers?.map((layer) => layer.kind)).toEqual([
      "black-white", "photo-filter", "selective-color", "color-lookup",
    ]);
    // Studio z-order(뒤→앞) 기준 stackIndex가 flatten 순서를 그대로 반영한다.
    expect(result.adjustmentLayers?.map((layer) => layer.stackIndex)).toEqual([0, 1, 2, 3]);
    // 데이터 없는 컬러 룩업과 근사인 선택 색상은 침묵하지 않고 메모가 알림에 남는다.
    expect(result.skipped.map(resolveStudioPsdSkipEntry).join(" ")).toContain("파라미터만 보존");
    expect(result.skipped.map(resolveStudioPsdSkipEntry).join(" ")).toContain("선택 색상");
  });

  it("알 수 없는 조정 종류는 종류·사유와 함께 제외가 보고된다", async () => {
    const psd = samplePsd([
      leaf({ name: "미래조정", adjustment: { type: "mystery" } as never }),
    ]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.adjustmentLayers).toBeUndefined();
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({
      code: "adjustmentUnsupported",
      params: { psdType: "mystery" },
    });
    expect(result.lossManifest?.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        feature: "adjustment-layer",
        disposition: "dropped",
        count: 1,
      }),
    ]));
  });

  it("조정 리포트는 충실도별로 세고, 요약 문구와 래스터 stackIndex를 함께 남긴다", async () => {
    const psd = samplePsd([
      leaf({ name: "배경" }),
      leaf({ name: "레벨1", adjustment: { type: "levels", rgb: { shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 } } }),
      leaf({ name: "룩업1", adjustment: { type: "color lookup", lookupType: "3dlut", lut3DFileName: "look.cube" } }),
      leaf({ name: "미래조정", adjustment: { type: "mystery" } as never }),
    ]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    // PSD 레코드와 Studio z-order(뒤→앞): 배경(0) · 레벨(1) · 룩업(2) · 미래조정(3, 제외)
    expect(result.elements.map((element) => element.stackIndex)).toEqual([0]);
    expect(result.adjustmentLayers?.map((layer) => layer.stackIndex)).toEqual([1, 2]);
    expect(result.adjustmentReport).toMatchObject({
      total: 3,
      restored: 2,
      dropped: 1,
      counts: { exact: 1, approximated: 0, "preserved-only": 1, dropped: 1 },
    });
    expect(result.adjustmentReport?.rows.map((row) => [row.name, row.fidelity])).toEqual([
      ["레벨1", "exact"],
      ["룩업1", "preserved-only"],
      ["미래조정", "dropped"],
    ]);
    const message = psdImportResultMessage(result);
    expect(message).toContain("조정 레이어 2개 복원(파라미터만 보존 1)");
    // 손실 명세의 조정 결정에도 충실도 집계가 드러난다 — 전부 "그대로"로 뭉뚱그리지 않는다.
    const adjustmentDecision = result.lossManifest?.decisions.find(
      (decision) => decision.feature === "adjustment-layer" && decision.disposition === "preserved",
    );
    expect(adjustmentDecision?.code).toBe("decisionAdjustmentPreserved");
    expect(adjustmentDecision?.params?.fidelitySummary).toContain("파라미터만 보존 1개");
    expect(adjustmentDecision?.params?.caveat).toBe("approx");
  });

  it("text/smart object/effects/group losses are aggregated without parsing skipped strings", async () => {
    const psd = samplePsd([
      group([
        leaf({
          name: "복합 레이어",
          text: {} as Layer["text"],
          placedLayer: {} as Layer["placedLayer"],
          effects: {} as Layer["effects"],
        }),
      ], { name: "폴더" }),
    ]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    const byFeature = new Map(
      result.lossManifest?.decisions.map((decision) => [decision.feature, decision]),
    );
    expect(byFeature.get("groups")).toMatchObject({ disposition: "preserved", count: 1 });
    expect(byFeature.get("text")).toMatchObject({ disposition: "rasterized", count: 1 });
    expect(byFeature.get("smart-object")).toMatchObject({ disposition: "rasterized", count: 1 });
    expect(byFeature.get("layer-effects")).toMatchObject({ disposition: "dropped", count: 1 });
  });

  it("불투명도<1·블렌드 모드·(그룹 유래) 숨김을 El 필드로 반영한다", async () => {
    const psd = samplePsd([
      group([leaf({ name: "반투명", opacity: 0.4, blendMode: "multiply" })], { hidden: true }),
    ]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.elements[0].opacity).toBeCloseTo(0.4);
    expect(result.elements[0].blendMode).toBe("multiply");
    expect(result.elements[0].hidden).toBe(true);
  });

  it("불투명도 1·기본 블렌드 모드·비숨김은 필드를 아예 생략한다(El 관례)", async () => {
    const psd = samplePsd([leaf({ name: "보통", opacity: 1, blendMode: "normal" })]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.elements[0].opacity).toBeUndefined();
    expect(result.elements[0].blendMode).toBeUndefined();
    expect(result.elements[0].hidden).toBeUndefined();
  });

  it("이펙트·스마트오브젝트·텍스트 레이어는 이미지로 가져오되 각각 알림을 남긴다", async () => {
    const psd = samplePsd([
      leaf({ name: "이펙트있음", effects: { dropShadow: [] } }),
      leaf({ name: "스마트오브젝트", placedLayer: { id: "1", type: "raster", transform: [] } }),
      leaf({ name: "텍스트", text: { text: "hi" } }),
    ]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.elements).toHaveLength(3);
    expect(result.skipped).toHaveLength(3);
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "effectsNotReflected", params: { name: "이펙트있음" } }),
        expect.objectContaining({ code: "smartObjectPreview", params: { name: "스마트오브젝트" } }),
        expect.objectContaining({ code: "textComplexPreserved", params: { name: "텍스트" } }),
      ])
    );
  });

  it("래스터 마스크를 편집 가능한 maskSrc로 연결하고 layer-local raster 입력을 전달한다", async () => {
    const mask = { top: 230, left: 120, bottom: 270, right: 170 };
    const psd = samplePsd([
      leaf({ name: "마스크", left: 100, top: 200, right: 200, bottom: 300, mask }),
    ]);
    const captured: Parameters<NonNullable<PsdImportDeps["rasterizeMaskImpl"]>>[0][] = [];
    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, undefined, (input) => {
        captured.push(input);
        return { maskSrc: "data:image/png;base64,MASK", warnings: [] };
      }),
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      layerLeft: 100,
      layerTop: 200,
      layerPixelWidth: 100,
      layerPixelHeight: 100,
      masks: [{ kind: "primary", mask }],
    });
    expect(result.elements[0]).toMatchObject({
      src: "data:image/png;base64,AAAA",
      maskSrc: "data:image/png;base64,MASK",
    });
    expect(result.elements[0].maskEnabled).toBeUndefined();
    expect(result.skipped).toEqual([]);
  });

  it("Photoshop에서 꺼진 마스크는 픽셀을 보존하면서 maskEnabled=false로 가져온다", async () => {
    const psd = samplePsd([leaf({ name: "꺼짐", mask: { disabled: true } })]);
    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, undefined, () => ({
        maskSrc: "data:image/png;base64,OFF",
        disabled: true,
        warnings: [],
      })),
    );
    expect(result.elements[0]).toMatchObject({
      maskSrc: "data:image/png;base64,OFF",
      maskEnabled: false,
    });
  });

  it("손상·인코딩 실패 마스크는 레이어 자체를 숨기지 않고 경고만 남긴다", async () => {
    const psd = samplePsd([leaf({ name: "손상", mask: {} })]);
    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, undefined, () => ({
        warnings: ["마스크 픽셀 데이터가 없거나 손상되어 원본 레이어를 가리지 않고 가져왔어요."],
      })),
    );
    expect(result.elements[0].src).toBeTruthy();
    expect(result.elements[0].maskSrc).toBeUndefined();
    expect(result.elements[0].maskEnabled).toBeUndefined();
    expect(result.skipped.map(resolveStudioPsdSkipEntry)).toEqual([
      "손상: 마스크 픽셀 데이터가 없거나 손상되어 원본 레이어를 가리지 않고 가져왔어요.",
    ]);
  });

  it("vector-only와 vector raster/dual mask의 편집성 손실을 명시한다", async () => {
    const vectorMask = {} as NonNullable<Layer["vectorMask"]>;
    const psd = samplePsd([
      leaf({ name: "벡터전용", vectorMask }),
      leaf({
        name: "이중",
        vectorMask,
        mask: { fromVectorData: true },
        realMask: {},
      }),
    ]);
    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, undefined, () => ({
        maskSrc: "data:image/png;base64,DUAL",
        warnings: [],
      })),
    );
    expect(result.skipped.map(resolveStudioPsdSkipEntry).join(" ")).toContain("벡터 전용 마스크는 래스터 픽셀이 없어");
    expect(result.skipped.map(resolveStudioPsdSkipEntry).join(" ")).toContain("벡터 마스크를 편집 가능한 단일 래스터 마스크로 근사");
    expect(result.skipped.map(resolveStudioPsdSkipEntry).join(" ")).toContain("픽셀·벡터 이중 마스크");
  });

  it("realMask를 단일 authoritative source로 전달하고 primary는 parameter/fallback으로만 유지한다", async () => {
    const primary = { userMaskDensity: 0.5 };
    const real = { disabled: true };
    const captured: Parameters<NonNullable<PsdImportDeps["rasterizeMaskImpl"]>>[0][] = [];
    const psd = samplePsd([leaf({ name: "이중", mask: primary, realMask: real })]);

    await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, undefined, (input) => {
        captured.push(input);
        return { maskSrc: "data:image/png;base64,REAL", disabled: true, warnings: [] };
      }),
    );

    expect(captured[0]).toMatchObject({
      masks: [{ kind: "real", mask: real, parameterMask: primary }],
      fallbackMask: { kind: "primary", mask: primary },
    });
    expect(captured[0].masks).toHaveLength(1);
  });

  it("레이어가 하나도 없으면 안내 메시지를 남긴다", async () => {
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(samplePsd([])));
    expect(result.elements).toEqual([]);
    expect(result.skipped.map(resolveStudioPsdSkipEntry)).toEqual(["PSD에서 가져올 레이어를 찾지 못했어요."]);
  });

  it("legacy downscaleImpl을 호출하지 않고 원본 PNG를 보존한다", async () => {
    const captured: { dataUrl: string; maxW: number }[] = [];
    const psd = samplePsd([leaf({ name: "A" })]);
    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, async (dataUrl, maxW) => {
        captured.push({ dataUrl, maxW });
        return "data:image/webp;base64,DOWNSCALED";
      })
    );
    expect(captured).toEqual([]);
    expect(result.elements[0].src).toBe("data:image/png;base64,AAAA");
  });

  it("고해상도 source와 mask가 모두 원본 크기를 보존하며 불필요한 경고를 만들지 않는다", async () => {
    const raw = "data:image/png;base64,HIGH";
    const canvas = fakeCanvas(raw, 2_560, 1_600);
    const psd = samplePsd([
      leaf({
        name: "고해상도",
        right: 2_560,
        bottom: 1_600,
        canvas,
        mask: { left: 0, top: 0, right: 1, bottom: 1 },
      }),
    ]);
    let captured: Parameters<NonNullable<PsdImportDeps["rasterizeMaskImpl"]>>[0] | undefined;

    const result = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, async () => raw, (input) => {
        captured = input;
        return { warnings: [] };
      }),
    );

    expect(captured).toMatchObject({
      layerPixelWidth: 2_560,
      layerPixelHeight: 1_600,
      maxWidth: 2_560,
    });
    expect(result.elements[0].src).toBe(raw);
    expect(result.skipped).toEqual([]);
  });

  it("legacy proxy encoder가 있어도 source와 mask를 1280px로 축소하지 않는다", async () => {
    const canvas = fakeCanvas("data:image/png;base64,HIGH", 2_560, 1_600);
    const psd = samplePsd([
      leaf({
        right: 2_560,
        bottom: 1_600,
        canvas,
        mask: { left: 0, top: 0, right: 1, bottom: 1 },
      }),
    ]);
    let captured: Parameters<NonNullable<PsdImportDeps["rasterizeMaskImpl"]>>[0] | undefined;

    await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, async () => "data:image/webp;base64,PROXY", (input) => {
        captured = input;
        return { warnings: [] };
      }),
    );

    expect(captured?.maxWidth).toBe(2_560);
  });

  it("사용하지 않는 legacy proxy encoder 실패가 원본 보존 경로에 영향을 주지 않는다", async () => {
    const psd = samplePsd([leaf({ name: "A" })]);
    const thrown = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, async () => {
        throw new Error("decoder failed");
      }),
    );
    expect(thrown.elements[0].src).toBe("data:image/png;base64,AAAA");
    expect(thrown.skipped).toEqual([]);

    const empty = await importPsdFile(
      new File([], "t.psd"),
      720,
      depsFor(psd, async () => "data:,"),
    );
    expect(empty.elements[0].src).toBe("data:image/png;base64,AAAA");
    expect(empty.skipped).toEqual([]);
  });

  it("Canvas가 빈 PNG data URL을 반환하면 손상 레이어를 생성하지 않는다", async () => {
    const psd = samplePsd([leaf({ name: "빈 레이어", canvas: fakeCanvas("data:,") })]);
    const result = await importPsdFile(new File([], "t.psd"), 720, depsFor(psd));
    expect(result.elements).toEqual([]);
    expect(result.skipped.map(resolveStudioPsdSkipEntry)).toEqual(["빈 레이어: 래스터 PNG가 비어 있어 건너뜀"]);
  });

  it("readPsd 파싱이 실패하면 parseFailed 구조화 코드로 throw 한다", async () => {
    const badDeps: PsdImportDeps = {
      readPsdImpl: () => {
        throw new Error("broken");
      },
    };
    await expect(importPsdFile(new File([], "t.psd"), 720, badDeps)).rejects.toThrow(
      "parseFailed"
    );
  });

  it("does not let a .psb file bypass the explicit unsupported-container boundary", async () => {
    let parsed = false;
    await expect(importPsdFile(new File([], "large.psb"), 720, {
      readPsdImpl: () => {
        parsed = true;
        return samplePsd([]);
      },
    })).rejects.toThrow("psbUnsupported");
    expect(parsed).toBe(false);
  });

  it("ag-psd를 bounded bitmap decode와 불필요한 payload 생략 옵션으로 호출한다", async () => {
    const calls: unknown[] = [];
    await importPsdFile(new File([], "t.psd"), 720, {
      readPsdImpl: (_buffer, options) => {
        calls.push(options);
        return samplePsd([]);
      },
    });
    expect(calls).toEqual([{
      skipCompositeImageData: false,
      skipThumbnail: true,
      skipLinkedFilesData: true,
      totalMemoryLimit: PSD_IMPORT_MAX_DECODED_BYTES,
    }]);
  });

  it("declared/actual source bytes가 PSD browser file budget을 넘으면 parsing 전에 거부한다", async () => {
    let reads = 0;
    const oversized = {
      size: PSD_IMPORT_MAX_FILE_BYTES + 1,
      arrayBuffer: async () => {
        reads += 1;
        return new ArrayBuffer(0);
      },
    } as unknown as File;
    await expect(importPsdFile(oversized, 720)).rejects.toThrow("fileTooLarge");
    expect(reads).toBe(0);

    const mismatched = {
      size: 0,
      arrayBuffer: async () => ({ byteLength: PSD_IMPORT_MAX_FILE_BYTES + 1 }) as ArrayBuffer,
    } as unknown as File;
    await expect(importPsdFile(mismatched, 720)).rejects.toThrow("fileTooLarge");
  });

  it("file.arrayBuffer 자체가 실패하면 fileReadFailed 구조화 코드로 throw 한다", async () => {
    const brokenFile = { arrayBuffer: () => Promise.reject(new Error("disk error")) } as unknown as File;
    await expect(importPsdFile(brokenFile, 720, { readPsdImpl: () => samplePsd([]) })).rejects.toThrow(
      "fileReadFailed"
    );
  });
});

describe("PSD original-quality cancellation and progress", () => {
  it("does not read or decode a request cancelled before it starts", async () => {
    const controller = new AbortController();
    controller.abort();
    const file = new File([], "original.psd");
    const read = vi.spyOn(file, "arrayBuffer");
    const decode = vi.fn(() => samplePsd());
    await expect(importPsdFile(file, 720, { readPsdImpl: decode }, {
      signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(read).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
  });

  it("does not start decoding when cancelled during file reading", async () => {
    const controller = new AbortController();
    const file = new File([], "original.psd");
    vi.spyOn(file, "arrayBuffer").mockImplementation(async () => {
      controller.abort();
      return new ArrayBuffer(0);
    });
    const decode = vi.fn(() => samplePsd());
    await expect(importPsdFile(file, 720, { readPsdImpl: decode }, {
      signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(decode).not.toHaveBeenCalled();
  });

  it("stops between layers and never reports a cancelled document complete", async () => {
    const controller = new AbortController();
    const encoded = vi.fn(() => "data:image/png;base64,ORIGINAL");
    const canvas = { ...fakeCanvas(), toDataURL: encoded } as HTMLCanvasElement;
    const psd = samplePsd([leaf({ canvas }), leaf({ canvas }), leaf({ canvas })]);
    const stages: string[] = [];
    await expect(importPsdFile(new File([], "original.psd"), 720, {
      readPsdImpl: () => psd,
    }, {
      signal: controller.signal,
      onProgress: (progress) => {
        stages.push(progress.stage);
        if (progress.stage === "layers" && progress.completedLayers === 1) controller.abort();
      },
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(encoded).toHaveBeenCalledTimes(1);
    expect(stages).not.toContain("complete");
  });

  it("keeps native portrait/landscape PNG pixels independently of placement size", async () => {
    const resize = vi.fn(async () => "data:image/webp;base64,LOSSY");
    const psd = samplePsd([
      leaf({ canvas: fakeCanvas("data:image/png;base64,PORTRAIT", 1600, 4000) }),
      leaf({ canvas: fakeCanvas("data:image/png;base64,LANDSCAPE", 4000, 1600) }),
    ], { width: 4000, height: 4000 });
    const progress: number[] = [];
    const result = await importPsdFile(new File([], "original.psd"), 720, {
      readPsdImpl: () => psd, downscaleImpl: resize,
    }, { onProgress: (value) => { if (value.stage === "layers" || value.stage === "complete") progress.push(value.completedLayers); } });
    expect(resize).not.toHaveBeenCalled();
    expect(result.scale).toBe(0.18);
    expect(result.elements.map((element) => element.src)).toEqual([
      "data:image/png;base64,PORTRAIT", "data:image/png;base64,LANDSCAPE",
    ]);
    expect(result.lossManifest?.decisions.some((decision) =>
      decision.feature === "resolution" && decision.disposition === "rasterized",
    )).toBe(false);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(2);
  });

  it("does not let a presentation callback failure discard successfully decoded pixels", async () => {
    const result = await importPsdFile(new File([], "original.psd"), 720, {
      readPsdImpl: () => samplePsd([leaf()]),
    }, { onProgress: () => { throw new Error("view detached"); } });
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0].src).toBe("data:image/png;base64,AAAA");
  });
});

describe("인코딩 PNG 상주 메모리 회계 (성능/메모리)", () => {
  it("base64 data URL의 디코딩 바이트를 패딩까지 정확히 추정한다", () => {
    expect(estimatePsdDataUrlDecodedBytes("data:image/png;base64,AAAA")).toBe(3);
    expect(estimatePsdDataUrlDecodedBytes("data:image/png;base64,AAA=")).toBe(2);
    expect(estimatePsdDataUrlDecodedBytes("data:image/png;base64,AA==")).toBe(1);
    expect(estimatePsdDataUrlDecodedBytes("data:,abc")).toBe(3);
    expect(PSD_IMPORT_MAX_ENCODED_PNG_BYTES).toBe(Math.floor(PSD_IMPORT_MAX_DECODED_BYTES * 1.5));
  });

  it("회계는 상한을 넘는 charge를 거부하고 피크·누적을 기록한다", () => {
    const account = createPsdEncodedPngAccountant(10);
    expect(account.chargeLayer(4)).toBe(true);
    expect(account.chargeLayer(5)).toBe(true);
    expect(account.chargeLayer(2)).toBe(false); // 9 + 2 > 10
    expect(account.chargeMask(1)).toBe(true);
    expect(account.chargeComposite(1)).toBe(false); // 이미 상한 도달
    expect(account.snapshot()).toEqual({
      budgetBytes: 10,
      layerBytes: 9,
      maskBytes: 1,
      compositeBytes: 0,
      totalBytes: 10,
      peakLayerBytes: 5,
      layerCount: 2,
      skippedLayerCount: 1,
      droppedMaskCount: 0,
      compositeSkipped: true,
    });
  });

  it("가져오기 결과에 레이어·합성본 상주 메모리가 측정·기록된다", async () => {
    const psd = samplePsd(
      [leaf({ name: "A" }), leaf({ name: "B" })],
      { canvas: fakeCanvas("data:image/png;base64,AAAAAAAA", 720, 1080) },
    );
    const result = await importPsdFile(new File([], "t.psd"), 720, {
      readPsdImpl: () => psd,
    });
    // 레이어 2개 x 3바이트(AAAA) + 합성본 6바이트(AAAAAAAA)
    expect(result.encodedPngMemory).toEqual({
      budgetBytes: PSD_IMPORT_MAX_ENCODED_PNG_BYTES,
      layerBytes: 6,
      maskBytes: 0,
      compositeBytes: 6,
      totalBytes: 12,
      peakLayerBytes: 3,
      layerCount: 2,
      skippedLayerCount: 0,
      droppedMaskCount: 0,
      compositeSkipped: false,
    });
    expect(result.lossManifest?.budgets.maxEncodedPngBytes).toBe(PSD_IMPORT_MAX_ENCODED_PNG_BYTES);
  });

  it("MAX_PSD_GROUP_DEPTH 초과 폴더 중첩은 명확히 거부하고 상한 내 중첩은 importPsdFile까지 허용한다", async () => {
    const buildNested = (depth: number): Layer => {
      let node: Layer = leaf({ name: "deep" });
      for (let i = 0; i < depth; i += 1) node = group([node], { name: `g-${i}`, opacity: 0.99 });
      return node;
    };
    const depth64Psd = samplePsd([buildNested(MAX_PSD_GROUP_DEPTH)]);
    expect(flattenPsdLayers(depth64Psd)).toHaveLength(1);
    const imported = await importPsdFile(new File([], "deep64.psd"), 720, { readPsdImpl: () => depth64Psd });
    expect(imported.elements).toHaveLength(1);
    expect(imported.skipped.filter((s) => s.code === "groupComposite")).toHaveLength(MAX_PSD_GROUP_DEPTH);
    const depth65Psd = samplePsd([buildNested(MAX_PSD_GROUP_DEPTH + 1)]);
    expect(() => flattenPsdLayers(depth65Psd)).toThrow(/중첩 깊이/);
    await expect(
      importPsdFile(new File([], "deep65.psd"), 720, { readPsdImpl: () => depth65Psd }),
    ).rejects.toThrow(/중첩 깊이/);
  });
});
